import axios from "axios"
import { useRouter } from "next/router"
import { useEffect, useRef, useState, type FormEvent } from "react"
import {
  CheckoutProofForm,
  PaymentCheckout,
  PaymentCheckoutLoading,
  PaymentCheckoutStatus,
  checkoutButtonClass,
  checkoutHeadingClass,
  checkoutDisclosureClass,
  checkoutFieldClass,
  checkoutProofToggleClass,
  checkoutTextActionClass,
  formatCheckoutDate,
  formatCheckoutRupees,
  type CheckoutPaymentProof,
} from "../../components/PaymentCheckout"
import { UpiPaymentOptions } from "../../components/UpiPaymentOptions"
import type { TenantPortalInvoice } from "../../lib/contracts"
import {
  OWNER_BACKEND_BASE_URL,
  PAYMENTS_MANUAL_PROOF_PATH,
  PUBLIC_INVOICES_PATH,
  canonicalPaymentStatus,
  isManualPaymentApproved,
  isManualPaymentDeclined,
  isManualPaymentUnderReview,
} from "../../lib/sharedRules"

const api = process.env.NEXT_PUBLIC_BACKEND_BASE_URL || OWNER_BACKEND_BASE_URL

type RentQr = {
  amountPaise: number
  reference: string
  upiId?: string | null
  uri?: string | null
  qr?: string | null
}

type RentState = "READY" | "REVIEW" | "PAID" | "PARTIAL" | "DECLINED" | "UNAVAILABLE" | "UTILITY"

function rentState(invoice: TenantPortalInvoice, token: string): RentState {
  const status = invoice.status.trim().toUpperCase()
  if (/^(EBILL|UTIL)-/i.test(invoice.invoiceNumber || "") || token.startsWith("util_")) return "UTILITY"
  if (invoice.alreadyPaid || canonicalPaymentStatus(status) === "PAID" || isManualPaymentApproved(invoice.manualPaymentStatus)) return "PAID"
  if (["DRAFT", "CANCELLED", "SUPERSEDED"].includes(status) || invoice.amount <= 0) return "UNAVAILABLE"
  if (isManualPaymentUnderReview(invoice.manualPaymentStatus)) return "REVIEW"
  if (isManualPaymentDeclined(invoice.manualPaymentStatus)) return "DECLINED"
  if (status === "PARTIALLY_PAID" || status === "PARTIAL" || invoice.manualPaymentStatus === "PARTIAL_APPROVED") return "PARTIAL"
  return "READY"
}

function paymentMessage(error: unknown, fallback: string) {
  if (!axios.isAxiosError(error)) return fallback
  const data = error.response?.data
  if (typeof data === "string" && data.trim()) return data
  if (typeof data?.message === "string" && data.message.trim()) return data.message
  return fallback
}

export default function PayPage() {
  const router = useRouter()
  const queryToken = Array.isArray(router.query.tenantId) ? router.query.tenantId[0] : router.query.tenantId
  const token = (queryToken || "").replace(/^(?:\{\{.*?\}\}|%7B%7B1%7D%7D)/i, "").trim()
  const orderId = typeof router.query.order_id === "string" ? router.query.order_id : ""
  const utilityLink = /^upi_[0-9a-f-]{36}$/i.test(token)

  useEffect(() => {
    if (router.isReady && utilityLink) void router.replace({ pathname: "/utility-pay", query: { token } })
  }, [router, router.isReady, token, utilityLink])

  return <RentCheckout key={token} token={token} orderId={orderId} ready={router.isReady && !utilityLink} />
}

function RentCheckout({ token, orderId, ready }: { token: string; orderId: string; ready: boolean }) {
  const router = useRouter()
  const [invoice, setInvoice] = useState<TenantPortalInvoice | null>(null)
  const [qr, setQr] = useState<RentQr | null>(null)
  const [amountDraft, setAmountDraft] = useState("")
  const [requestedAmount, setRequestedAmount] = useState("")
  const [proofMode, setProofMode] = useState<"transfer" | "cheque" | null>(null)
  const [showDeclinedOptions, setShowDeclinedOptions] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState("")
  const submitting = useRef(false)
  const invalidateLoad = useRef<(() => void) | null>(null)
  const reload = useRef<(() => void) | null>(null)
  const state = invoice ? rentState(invoice, token) : null
  const declined = state === "DECLINED" && !showDeclinedOptions
  const canPay = state === "READY" || state === "PARTIAL" || (state === "DECLINED" && showDeclinedOptions)
  const bankAvailable = Boolean(invoice?.accountNumber && invoice?.ifsc)
  const chequeOnFile = invoice?.manualPaymentMethod === "CHEQUE"
  const correctionMode = chequeOnFile ? "cheque" : "transfer"

  useEffect(() => {
    if (!ready) return
    if (!token) {
      setLoadError("Open the payment link on your rent invoice.")
      return
    }

    let active = true
    let controller: AbortController | null = null
    const load = async () => {
      if (!active || submitting.current) return
      controller?.abort()
      const request = new AbortController()
      controller = request
      setRefreshing(true)
      try {
        const { data } = await axios.get<TenantPortalInvoice>(
          `${api}${PUBLIC_INVOICES_PATH}/${encodeURIComponent(token)}`,
          { signal: request.signal }
        )
        if (request.signal.aborted) return

        if (orderId) {
          // Older gateway return URLs still use the committed payment-status screen.
          const query = new URLSearchParams({ invoice: data.invoiceId, token, order_id: orderId })
          void router.replace(`/success?${query}`)
          return
        }

        setInvoice(data)
        const currentState = rentState(data, token)
        if (currentState !== "READY" && currentState !== "PARTIAL" && !(currentState === "DECLINED" && showDeclinedOptions)) {
          setQr(null)
          setLoadError("")
          return
        }

        const { data: checkout } = await axios.post<RentQr>(
          api + "/rent/upi/checkout",
          { token, amount: requestedAmount || undefined },
          { signal: request.signal }
        )
        if (request.signal.aborted) return
        setQr(checkout)
        setLoadError("")
      } catch (error) {
        if (request.signal.aborted) return
        if (axios.isAxiosError(error) && error.response?.status === 404) setInvoice(null)
        setQr(null)
        setLoadError(paymentMessage(error, "Unable to check this payment right now. Please try again."))
      } finally {
        if (!request.signal.aborted) setRefreshing(false)
      }
    }
    const abort = () => controller?.abort()
    reload.current = load
    invalidateLoad.current = abort
    void load()

    const onVisibility = () => { if (document.visibilityState === "visible") void load() }
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      active = false
      document.removeEventListener("visibilitychange", onVisibility)
      abort()
      reload.current = null
      invalidateLoad.current = null
    }
  }, [ready, token, orderId, requestedAmount, showDeclinedOptions, router])

  useEffect(() => {
    if (!state || ["PAID", "UNAVAILABLE", "UTILITY", "DECLINED"].includes(state)) return
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") reload.current?.()
    }, 30_000)
    return () => window.clearInterval(interval)
  }, [state])

  function changeAmount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = amountDraft.trim()
    if (next === requestedAmount) {
      reload.current?.()
      return
    }
    setQr(null)
    setLoadError("")
    setRequestedAmount(next)
  }

  async function submitProof({ utr, chequeNumber, proof, claimedAmount, method }: CheckoutPaymentProof) {
    if (!invoice || !(canPay || declined) || submitting.current) return
    submitting.current = true
    invalidateLoad.current?.()
    let submitted = false
    try {
      const form = new FormData()
      form.append("token", token)
      form.append("method", method)
      if (utr) form.append("utr", utr)
      if (chequeNumber) form.append("chequeNumber", chequeNumber)
      if (proof) form.append("proof", proof)
      const amount = claimedAmount || (method !== "CHEQUE" ? (qr ? (qr.amountPaise / 100).toFixed(2) : requestedAmount) : "")
      if (amount) form.append("claimedAmount", amount)
      await axios.post(api + PAYMENTS_MANUAL_PROOF_PATH, form)
      submitted = true
      setInvoice({ ...invoice, manualPaymentStatus: "SUBMITTED", manualPaymentMethod: method })
      setQr(null)
      setLoadError("")
      setProofMode(null)
      setAmountDraft("")
      setRequestedAmount("")
      setShowDeclinedOptions(false)
    } finally {
      submitting.current = false
      if (submitted) reload.current?.()
      else setRefreshing(false)
    }
  }

  const visibleQr = canPay && !loadError && qr?.uri && qr.qr && qr.upiId ? {
    uri: qr.uri,
    qr: qr.qr,
    upiId: qr.upiId,
  } : null
  const showBankFallback = canPay && !loadError && !!qr && !visibleQr && bankAvailable
  const paymentAmount = qr?.amountPaise ?? invoice?.amount
  const step = state === "PAID" ? 3 : state === "PARTIAL" ? 2 : state === "REVIEW" || declined ? 1 : 0

  const maintenanceCharge = invoice?.invoiceNumber?.startsWith("MNT-") === true
  const checkoutTitle = maintenanceCharge ? "Maintenance checkout" : "Rent checkout"
  const checkoutPaymentLabel = maintenanceCharge ? "Maintenance payment" : "Rent payment"
  return <PaymentCheckout
    title={checkoutTitle}
    label={state === "PAID" ? "Invoice total" : state === "PARTIAL" && paymentAmount === invoice?.amount ? "Remaining balance" : checkoutPaymentLabel}
    amount={paymentAmount == null ? null : formatCheckoutRupees(paymentAmount / 100)}
    rows={invoice ? [
      ["Payee", invoice.companyName],
      ["Tenant", invoice.tenantName],
      ["Invoice", invoice.invoiceNumber],
      ["Due date", formatCheckoutDate(invoice.dueDate) || invoice.dueDate],
      ["Outstanding balance", qr && qr.amountPaise < invoice.amount ? formatCheckoutRupees(invoice.amount / 100) : null],
      ["Payment reference", qr?.reference],
    ] : undefined}
    steps={[
      proofMode === "cheque" || (chequeOnFile && !canPay) ? "Cheque" :
        showBankFallback || ["NEFT_RTGS", "BANK_TRANSFER"].includes(invoice?.manualPaymentMethod || "") ? "Bank transfer" : "UPI transfer",
      "Proof review", "Funds received", maintenanceCharge ? "Charge paid" : "Rent paid",
    ]}
    step={step}
    needsAttention={declined || state === "UNAVAILABLE"}
    loadError={loadError}
    refreshing={refreshing}
    onRefresh={token && (loadError || (!canPay && !!state) || (canPay && !visibleQr)) ? () => reload.current?.() : undefined}
  >
    {!invoice && <PaymentCheckoutLoading title={checkoutTitle} loadError={loadError} />}

    {state === "REVIEW" && <PaymentCheckoutStatus
      title={chequeOnFile ? "Cheque awaiting clearance" : "Proof received"}
      text={chequeOnFile
        ? "Your landlord will review the cheque after it clears in their bank. Revisit this link for the result."
        : "Your landlord will match your transfer to a bank credit. Revisit this link to check the result before making another payment."}
    />}
    {state === "PAID" && <PaymentCheckoutStatus title="Payment confirmed" text="Your invoice has been paid." tone="green">
      {invoice?.publicUrl && <a className={checkoutButtonClass} href={invoice.publicUrl} target="_blank" rel="noreferrer">Open receipt</a>}
    </PaymentCheckoutStatus>}
    {state === "PARTIAL" && <p role="status" className="rounded-xl bg-blue-50 p-4 text-sm leading-relaxed text-blue-950">
      A partial payment was confirmed. You can pay the remaining balance below.
    </p>}
    {declined && <PaymentCheckoutStatus
      title="Proof couldn’t be verified"
      text={invoice?.manualPaymentReviewNote || (chequeOnFile
        ? "Check the cheque with your landlord before submitting another payment."
        : "Check the transfer details with your landlord before paying again.")}
      tone="amber"
    >
      <button type="button" aria-expanded={proofMode === correctionMode} onClick={() => setProofMode(mode => mode === correctionMode ? null : correctionMode)} className={checkoutProofToggleClass}>{proofMode === correctionMode ? "Hide proof form" : "Submit corrected proof"}</button>
      <button type="button" className={checkoutTextActionClass} onClick={() => { setProofMode(null); setShowDeclinedOptions(true) }}>Show payment options</button>
    </PaymentCheckoutStatus>}
    {state === "UTILITY" && <PaymentCheckoutStatus title="Utility bill" text="Open Utilities for the current payment link and biller status.">
      <a className={checkoutButtonClass} href="/tenant?tab=utilities">Open tenant Utilities</a>
      {invoice?.publicUrl && <a className={checkoutTextActionClass} href={invoice.publicUrl} target="_blank" rel="noreferrer">Open utility document</a>}
    </PaymentCheckoutStatus>}
    {state === "UNAVAILABLE" && <PaymentCheckoutStatus title="This invoice is unavailable for payment" text="Ask your landlord for a current rent payment link." tone="amber" />}

    {canPay && <div className="space-y-5">
      {visibleQr && <UpiPaymentOptions key={token} {...visibleQr} />}
      {!visibleQr && <div className="space-y-2">
        <h1 className={checkoutHeadingClass}>{loadError ? "Submit an existing payment" : showBankFallback ? "Pay by NEFT / RTGS" : "Pay your rent"}</h1>
        {refreshing && !loadError && <p role="status" className="text-sm text-slate-600">Preparing your UPI QR…</p>}
        {qr && !qr.uri && <p className="rounded-xl bg-amber-50 p-4 text-sm leading-relaxed text-amber-950">
          {bankAvailable ? "Use the bank details below to transfer your rent." : "Ask your landlord for payment details before transferring."}
        </p>}
      </div>}
      <div className="space-y-2">
        {bankAvailable && qr && !loadError && <details open={showBankFallback || undefined} className={checkoutDisclosureClass}>
          <summary className="cursor-pointer font-semibold text-blue-900">Bank transfer details (NEFT / RTGS)</summary>
          <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2">
            <dt>Bank</dt><dd className="break-words font-semibold">{invoice?.bankName || "—"}</dd>
            <dt>Account</dt><dd className="break-all font-semibold">{invoice?.accountNumber}</dd>
            <dt>IFSC</dt><dd className="break-all font-semibold">{invoice?.ifsc}</dd>
          </dl>
        </details>}
        <details className={checkoutDisclosureClass}>
          <summary className="cursor-pointer font-semibold text-blue-900">Pay a different amount?</summary>
          <form className="mt-3 space-y-3" onSubmit={changeAmount}>
            <label className="block">Amount to pay in rupees
              <input className={checkoutFieldClass} value={amountDraft} onChange={event => setAmountDraft(event.target.value)} inputMode="decimal" pattern="[0-9]{1,12}([.][0-9]{1,2})?" maxLength={15} placeholder="Leave blank for the full balance" />
            </label>
            <button type="submit" className={checkoutButtonClass} disabled={refreshing}>Update amount</button>
          </form>
        </details>
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="button" aria-expanded={proofMode === "transfer"} onClick={() => setProofMode(mode => mode === "transfer" ? null : "transfer")} className={checkoutProofToggleClass}>
          {proofMode === "transfer" ? "Hide transfer proof form" : "Already transferred? Submit proof"}
        </button>
        <button type="button" aria-expanded={proofMode === "cheque"} onClick={() => setProofMode(mode => mode === "cheque" ? null : "cheque")} className={checkoutProofToggleClass}>
          {proofMode === "cheque" ? "Hide cheque form" : "Pay by cheque"}
        </button>
      </div>
    </div>}

    {(canPay || declined) && proofMode && <CheckoutProofForm
      key={proofMode}
      cheque={proofMode === "cheque"}
      onSubmit={submitProof}
      getError={error => paymentMessage(error, "Unable to submit proof. Check your payment details and try again.")}
      allowScreenshotOnly
      allowBankTransfer={bankAvailable}
      autoFocus
    />}
    {invoice?.publicUrl && state !== "PAID" && state !== "UTILITY" && <a className={checkoutTextActionClass} href={invoice.publicUrl} target="_blank" rel="noreferrer">Open rent invoice</a>}
  </PaymentCheckout>
}
