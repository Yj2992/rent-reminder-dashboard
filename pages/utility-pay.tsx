import { useRouter } from "next/router"
import { useEffect, useRef, useState } from "react"
import axios from "axios"
import { OWNER_BACKEND_BASE_URL } from "../lib/sharedRules"
import { UpiPaymentOptions } from "../components/UpiPaymentOptions"
import {
  CheckoutProofForm,
  PaymentCheckout,
  PaymentCheckoutLoading,
  PaymentCheckoutStatus,
  checkoutButtonClass,
  checkoutProofToggleClass,
  formatCheckoutDate,
  formatCheckoutRupees,
  type CheckoutPaymentProof,
} from "../components/PaymentCheckout"

const api = process.env.NEXT_PUBLIC_BACKEND_BASE_URL || OWNER_BACKEND_BASE_URL
const states = {
  PENDING: { title: "Proof received", text: "We’ll check the UTR against our bank credits. You can revisit this link to see the result.", step: 1 },
  EXCEPTION_REVIEW: { title: "Payment needs a closer look", text: "Rentomatic will review the transfer details. Keep your UTR and wait for an update before paying again.", step: 1 },
  EXCEPTION_CLOSED: { title: "Payment review completed", text: "Contact Rentomatic with your UTR for the outcome before making another transfer.", step: 1 },
  DECLINED: { title: "Proof couldn’t be verified", text: "Contact Rentomatic with the UTR from your UPI app before making another transfer.", step: 1 },
  COLLECTED: { title: "Rentomatic received your payment", text: "Your share is confirmed. Check this page for biller confirmation.", step: 2 },
  APPROVED: { title: "Rentomatic received your payment", text: "Open Utilities to see whether the biller has confirmed the payment.", step: 2 },
  AWAITING_SETTLEMENT: { title: "Awaiting payment to the biller", text: "Rentomatic received your share. The bill is queued for settlement.", step: 2 },
  SETTLEMENT_PROCESSING: { title: "Bill settlement in progress", text: "Rentomatic received your share and is processing the bill payment.", step: 2 },
  SETTLEMENT_REVIEW: { title: "Settlement is under review", text: "Rentomatic received your share and is checking the provider’s result. There’s no action needed from you.", step: 2 },
  REFUNDED: { title: "Your transfer was refunded", text: "Check your bank or UPI app for the refund. Open Utilities for the current bill status.", step: 2 },
  PARTIALLY_REFUNDED: { title: "A partial refund was recorded", text: "Contact Rentomatic if you need the refund amount or reference.", step: 2 },
  BILLER_PAID: { title: "Biller confirmed payment", text: "Your utility bill has been paid. Open Utilities to find your receipt when it’s available.", step: 3 },
} as const

type PaymentDetails = {
  amount?: string
  reference?: string
  payerRole?: string
  shared?: "true" | "false"
  dueDate?: string
  biller?: string
  consumerLast4?: string
  submittedAt?: string
  collectedAt?: string
  settledAt?: string
  receiptNumber?: string
} & (
  | { status: "READY"; amount: string; upiId: string; upiUri: string; qr: string }
  | { status: "PROOF_ONLY"; reason: "PAUSED" | "LINK_EXPIRED" | "BILL_CHANGED" }
  | { status: keyof typeof states }
)

function messageFrom(error: unknown, fallback: string) {
  return axios.isAxiosError(error) && typeof error.response?.data?.message === "string" ? error.response.data.message : fallback
}

export default function UtilityPay() {
  const router = useRouter()
  const token = typeof router.query.token === "string" ? router.query.token : ""
  const [checkout, setCheckout] = useState<{ token: string; details: PaymentDetails } | null>(null)
  const [showProof, setShowProof] = useState(false)
  const [loadError, setLoadError] = useState("")
  const [refreshing, setRefreshing] = useState(false)
  const reload = useRef<(() => void) | null>(null)
  const submitting = useRef(false)
  const details = checkout?.token === token ? checkout.details : null
  const detailsStatus = details?.status
  const needsAttention = detailsStatus === "DECLINED" || detailsStatus === "EXCEPTION_REVIEW" ||
    detailsStatus === "EXCEPTION_CLOSED" || detailsStatus === "SETTLEMENT_REVIEW"
  const stage = detailsStatus && detailsStatus !== "READY" && detailsStatus !== "PROOF_ONLY" ? states[detailsStatus] : null
  const amount = details?.amount ? formatCheckoutRupees(Number(details.amount)) : null
  const canSubmit = detailsStatus === "READY" || detailsStatus === "PROOF_ONLY"

  useEffect(() => {
    if (!router.isReady) return
    setShowProof(false)
    setLoadError("")
    if (!token) {
      setLoadError("Open the payment link shared by Rentomatic.")
      return
    }
    let active = true
    let controller: AbortController | null = null
    const load = () => {
      if (!active || submitting.current) return
      controller?.abort()
      const request = new AbortController()
      controller = request
      setRefreshing(true)
      axios.post<PaymentDetails>(api + "/utility/upi/details", { token }, { signal: request.signal }).then(({ data }) => {
        if (request.signal.aborted || submitting.current) return
        setCheckout({ token, details: data })
        setLoadError("")
      }).catch(error => {
        if (request.signal.aborted || submitting.current) return
        if (axios.isAxiosError(error) && [404, 409].includes(error.response?.status ?? 0)) setCheckout(null)
        setLoadError(messageFrom(error, "Unable to check this payment right now. Please try again."))
      }).finally(() => {
        if (!request.signal.aborted) setRefreshing(false)
      })
    }
    reload.current = load
    load()
    const onVisibility = () => { if (document.visibilityState === "visible") load() }
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      active = false
      document.removeEventListener("visibilitychange", onVisibility)
      controller?.abort()
      reload.current = null
    }
  }, [router.isReady, token])

  useEffect(() => {
    if (!detailsStatus || ["BILLER_PAID", "DECLINED", "EXCEPTION_CLOSED", "REFUNDED"].includes(detailsStatus)) return
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") reload.current?.()
    }, 30_000)
    return () => window.clearInterval(interval)
  }, [detailsStatus])

  async function submit({ utr, proof, claimedAmount }: CheckoutPaymentProof) {
    if (submitting.current || !details || !canSubmit || !token) return
    submitting.current = true
    try {
      const form = new FormData()
      form.append("token", token)
      form.append("utr", utr)
      if (claimedAmount) form.append("claimedAmount", claimedAmount)
      if (proof) form.append("proof", proof)
      const { data } = await axios.post<{ status?: "PENDING" | "EXCEPTION_REVIEW" }>(api + "/utility/upi/proof", form)
      setCheckout({ token, details: { ...details, status: data.status ?? "PENDING" } })
      setShowProof(false)
    } finally {
      submitting.current = false
      reload.current?.()
    }
  }

  const proofOnlyMessage = details?.status === "PROOF_ONLY" && {
    PAUSED: "New UPI payments are temporarily paused. If you’ve already transferred money, you can still submit your UTR.",
    LINK_EXPIRED: "This link has expired for new payments. If you already transferred money, submit your UTR below.",
    BILL_CHANGED: "The bill has changed since this link was issued. If you already transferred money, submit your UTR for review.",
  }[details.reason]
  const rows: Array<[string, string | null | undefined]> = [
    ["Biller", details?.biller || "Utility bill"],
    ["Meter", details?.consumerLast4 ? "Ending in " + details.consumerLast4 : null],
    ["Due date", formatCheckoutDate(details?.dueDate)],
    ["Payment reference", details?.reference],
  ]
  const activity: Array<[string, string | null | undefined]> = [
    ["Proof received", formatCheckoutDate(details?.submittedAt, true)],
    ["Bank credit confirmed", formatCheckoutDate(details?.collectedAt, true)],
    ["Biller payment confirmed", formatCheckoutDate(details?.settledAt, true)],
    ["Receipt number", details?.receiptNumber],
  ]

  return <PaymentCheckout
    title="Utility checkout"
    label={details?.shared === "true" ? (details.payerRole === "LANDLORD" ? "Owner’s share" : "Tenant’s share") : "Utility payment"}
    amount={amount}
    rows={details ? rows : undefined}
    steps={["UPI transfer", "Proof review", "Funds received", "Biller paid"]}
    step={stage?.step}
    needsAttention={needsAttention}
    loadError={loadError}
    refreshing={refreshing}
    onRefresh={token && (loadError || stage || detailsStatus === "PROOF_ONLY") ? () => reload.current?.() : undefined}
  >
    {!details && <PaymentCheckoutLoading title="Utility checkout" loadError={loadError} />}

    {details?.status === "READY" && !loadError && <div className="space-y-5">
      <UpiPaymentOptions key={token} uri={details.upiUri} qr={details.qr} upiId={details.upiId} />
      <button type="button" aria-expanded={showProof} onClick={() => setShowProof(open => !open)} className={checkoutProofToggleClass}>{showProof ? "Hide proof form" : "Already transferred? Submit proof"}</button>
    </div>}

    {details?.status === "READY" && loadError && <h1 className="text-2xl font-bold tracking-tight">Submit an existing payment</h1>}

    {proofOnlyMessage && <div className="space-y-2">
      <h1 className="text-2xl font-bold tracking-tight">Submit an existing payment</h1>
      <p className="rounded-xl bg-amber-50 p-4 text-sm leading-relaxed text-amber-950">{proofOnlyMessage}</p>
    </div>}

    {canSubmit && (showProof || detailsStatus === "PROOF_ONLY" || loadError) && <CheckoutProofForm
      key={token}
      onSubmit={submit}
      getError={error => messageFrom(error, "Unable to submit proof. Try again using the same UTR.")}
      standalone={detailsStatus === "PROOF_ONLY"}
      autoFocus={showProof}
    />}

    {stage && <PaymentCheckoutStatus
      title={stage.title}
      text={stage.text}
      tone={detailsStatus === "BILLER_PAID" ? "green" : needsAttention ? "amber" : "blue"}
      activity={activity}
    >
      {details?.payerRole !== "LANDLORD" && stage.step >= 2 && <a className={checkoutButtonClass} href="/tenant?tab=utilities">Open tenant Utilities</a>}
    </PaymentCheckoutStatus>}
  </PaymentCheckout>
}
