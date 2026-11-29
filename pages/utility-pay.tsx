import Head from "next/head"
import { useRouter } from "next/router"
import { useEffect, useRef, useState, type FormEvent } from "react"
import axios from "axios"
import { OWNER_BACKEND_BASE_URL } from "../lib/sharedRules"
import { upiPlatform, utilityUpiAppLinks } from "../lib/utilityUpiApps"

const api = process.env.NEXT_PUBLIC_BACKEND_BASE_URL || OWNER_BACKEND_BASE_URL
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" })
const calendar = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
const clock = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })
const fieldClass = "mt-2 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-sm outline-none placeholder:text-slate-500 focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
const buttonClass = "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1c55cf] px-4 py-3 text-sm font-semibold text-white! transition hover:bg-[#1748b1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:opacity-50"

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

function displayDate(value: string | undefined, formatter: Intl.DateTimeFormat) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.valueOf()) ? null : formatter.format(date)
}

function messageFrom(error: unknown, fallback: string) {
  return axios.isAxiosError(error) && typeof error.response?.data?.message === "string" ? error.response.data.message : fallback
}

function Progress({ step, needsAttention }: { step: number; needsAttention: boolean }) {
  return <ol aria-label="Payment progress" className="grid grid-cols-4 gap-1 border-t border-white/15 pt-5 sm:gap-2">
    {["UPI transfer", "Proof review", "Funds received", "Biller paid"].map((label, index) =>
      <li key={label} aria-current={step === index ? "step" : undefined} className="min-w-0 space-y-2">
        <span aria-hidden className={"block h-1 rounded-full " + (step === index && needsAttention ? "bg-amber-300" : index <= step ? "bg-sky-300" : "bg-slate-600")} />
        <span className={"block text-[11px] leading-snug " + (index <= step ? "font-semibold text-white" : "text-slate-300")}>{label}</span>
      </li>
    )}
  </ol>
}

function UpiPaymentOptions({ uri, qr, upiId }: { uri: string; qr: string; upiId: string }) {
  const [device, setDevice] = useState<{ platform: ReturnType<typeof upiPlatform>; pageUrl: string } | null>(null)
  const [choosing, setChoosing] = useState(false)
  useEffect(() => {
    setDevice({
      platform: upiPlatform(navigator.userAgent, navigator.platform, navigator.maxTouchPoints),
      pageUrl: window.location.href,
    })
  }, [])
  const links = device ? utilityUpiAppLinks(uri, device.platform, device.pageUrl) : []

  return <>
    <div>
      <h1 className="text-[25px] font-bold tracking-tight">Pay with UPI</h1>
      <p className="mt-1 text-sm leading-relaxed text-slate-600">
        {links.length ? "Choose your UPI app on this device or use the QR code." : "Scan the QR code with your UPI app."}
      </p>
    </div>
    {links.length > 0 && <div className="space-y-3">
      <button type="button" className={buttonClass} aria-expanded={choosing} aria-controls="upi-app-options" onClick={() => setChoosing(open => !open)}>
        Choose UPI app
      </button>
      <div id="upi-app-options" hidden={!choosing} className="space-y-3 rounded-xl border border-slate-200 p-3">
        <ul className="grid grid-cols-3 gap-2">
          {links.map(app => <li key={app.name}>
            <a href={app.href} className="flex min-h-11 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 px-2 py-2 text-center text-sm font-semibold text-blue-900! hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{app.name}</a>
          </li>)}
        </ul>
        {device?.platform === "android" && <p className="text-xs text-slate-600">
          <a href={uri} className="font-semibold text-blue-800! underline! underline-offset-2">Use your phone’s default UPI app</a>
        </p>}
        <p className="text-xs leading-relaxed text-slate-600">If the app doesn’t open, try Chrome or Safari, or use the QR code below.</p>
      </div>
    </div>}
    <div id="scan-upi-qr" className="flex scroll-mt-4 flex-col items-center gap-4 rounded-2xl border border-slate-200 bg-[#f6f8fd] p-4">
      <div className="rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qr} alt="Scan this QR in a UPI app to pay Rentomatic" width={320} height={320} className="size-44 sm:size-48" />
      </div>
      <dl className="text-center text-sm">
        <dt className="text-slate-600">Check the amount and UPI ID in your app before paying.</dt>
        <dd className="mt-1 break-all font-semibold text-slate-950">{upiId}</dd>
      </dl>
      {links.length > 0 && <a href={qr} download="rentomatic-upi-qr.png" className="text-xs font-semibold text-blue-800! underline! underline-offset-2">Save QR to scan from your app</a>}
    </div>
  </>
}

export default function UtilityPay() {
  const router = useRouter()
  const token = typeof router.query.token === "string" ? router.query.token : ""
  const [checkout, setCheckout] = useState<{ token: string; details: PaymentDetails } | null>(null)
  const [utr, setUtr] = useState("")
  const [proof, setProof] = useState<File | null>(null)
  const [claimedAmount, setClaimedAmount] = useState("")
  const [showProof, setShowProof] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState("")
  const [proofError, setProofError] = useState("")
  const [refreshing, setRefreshing] = useState(false)
  const reload = useRef<(() => void) | null>(null)
  const submitting = useRef(false)
  const proofInput = useRef<HTMLInputElement>(null)
  const details = checkout?.token === token ? checkout.details : null
  const detailsStatus = details?.status
  const needsAttention = detailsStatus === "DECLINED" || detailsStatus === "EXCEPTION_REVIEW" ||
    detailsStatus === "EXCEPTION_CLOSED" || detailsStatus === "SETTLEMENT_REVIEW"
  const stage = detailsStatus && detailsStatus !== "READY" && detailsStatus !== "PROOF_ONLY" ? states[detailsStatus] : null
  const amount = details?.amount ? currency.format(Number(details.amount)) : null
  const canSubmit = detailsStatus === "READY" || detailsStatus === "PROOF_ONLY"

  useEffect(() => {
    if (!router.isReady) return
    setUtr("")
    setProof(null)
    setClaimedAmount("")
    setShowProof(false)
    setProofError("")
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
        if (request.signal.aborted) return
        setCheckout({ token, details: data })
        setLoadError("")
      }).catch(error => {
        if (request.signal.aborted) return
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

  useEffect(() => {
    if (showProof) proofInput.current?.focus()
  }, [showProof])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || !details || !canSubmit || !token) return
    setProofError("")
    if (proof && (proof.size > 2_000_000 || !["image/png", "image/jpeg"].includes(proof.type))) {
      setProofError("Choose a PNG or JPEG image under 2 MB.")
      return
    }
    submitting.current = true
    setBusy(true)
    try {
      const form = new FormData()
      form.append("token", token)
      form.append("utr", utr.trim())
      if (claimedAmount.trim()) form.append("claimedAmount", claimedAmount.trim())
      if (proof) form.append("proof", proof)
      const { data } = await axios.post<{ status?: "PENDING" | "EXCEPTION_REVIEW" }>(api + "/utility/upi/proof", form)
      setCheckout({ token, details: { ...details, status: data.status ?? "PENDING" } })
      setUtr("")
      setProof(null)
      setClaimedAmount("")
    } catch (error) {
      setProofError(messageFrom(error, "Unable to submit proof. Try again using the same UTR."))
    } finally {
      submitting.current = false
      setBusy(false)
      reload.current?.()
    }
  }

  const proofOnlyMessage = details?.status === "PROOF_ONLY" && {
    PAUSED: "New UPI payments are temporarily paused. If you’ve already transferred money, you can still submit your UTR.",
    LINK_EXPIRED: "This link has expired for new payments. If you already transferred money, submit your UTR below.",
    BILL_CHANGED: "The bill has changed since this link was issued. If you already transferred money, submit your UTR for review.",
  }[details.reason]
  const rows = [
    ["Biller", details?.biller || "Utility bill"],
    ["Meter", details?.consumerLast4 ? "Ending in " + details.consumerLast4 : null],
    ["Due date", displayDate(details?.dueDate, calendar)],
    ["Payment reference", details?.reference],
  ]
  const activity = [
    ["Proof received", displayDate(details?.submittedAt, clock)],
    ["Bank credit confirmed", displayDate(details?.collectedAt, clock)],
    ["Biller payment confirmed", displayDate(details?.settledAt, clock)],
    ["Receipt number", details?.receiptNumber],
  ].filter(([, value]) => value)

  return <>
    <Head>
      <title>Utility checkout · Rentomatic</title>
      <meta name="robots" content="noindex, nofollow" />
      <meta name="referrer" content="no-referrer" />
    </Head>
    <main className="min-h-screen bg-[#edf2fa] px-4 py-5 text-[#152642] sm:px-8 sm:py-10 lg:py-14">
      <div className="mx-auto max-w-5xl">
        <div className="overflow-hidden rounded-3xl border border-white bg-white shadow-[0_18px_55px_-25px_#263f78]/40 md:grid md:grid-cols-[minmax(0,0.94fr)_minmax(0,1.26fr)]">
          <aside aria-label="Payment summary" className="bg-[radial-gradient(ellipse_at_top_left,#1d4b89_0%,#132a50_68%)] p-5 text-white sm:p-8">
            <div className="flex items-center gap-3">
              <span aria-hidden className="grid size-10 place-items-center rounded-xl border border-white/25 bg-white/15 text-lg font-bold">R</span>
              <span className="text-lg font-bold tracking-tight">Rentomatic</span>
            </div>
            <div className="my-6 sm:my-9">
              <p className="text-sm font-medium text-sky-100">{details?.shared === "true" ? (details.payerRole === "LANDLORD" ? "Owner’s share" : "Tenant’s share") : "Utility payment"}</p>
              {amount && <p className="mt-1.5 break-words text-4xl font-bold tracking-tight tabular-nums sm:text-5xl">{amount}</p>}
            </div>
            {details && <>
              <dl className="mb-6 space-y-3 text-sm sm:mb-8">
                {rows.map(([label, value]) => value && <div key={label} className="grid grid-cols-[auto_minmax(0,1fr)] gap-4">
                  <dt className="text-slate-300">{label}</dt>
                  <dd className={"text-right font-medium " + (label === "Payment reference" ? "break-all font-mono text-xs" : "break-words")}>{value}</dd>
                </div>)}
              </dl>
              <Progress step={stage?.step ?? 0} needsAttention={needsAttention} />
            </>}
          </aside>

          <section aria-label="Utility checkout" className="min-w-0 space-y-6 p-5 sm:p-8 lg:p-9">
            {!details && <div className="space-y-3">
              <h1 className="text-2xl font-bold tracking-tight">Utility checkout</h1>
              {!loadError && <p role="status" className="text-sm text-slate-600">Checking your payment link…</p>}
            </div>}

            {details?.status === "READY" && !loadError && <div className="space-y-5">
              <UpiPaymentOptions key={token} uri={details.upiUri} qr={details.qr} upiId={details.upiId} />
              <button type="button" aria-expanded={showProof} onClick={() => setShowProof(open => !open)} className="block w-full text-center text-sm font-semibold text-blue-800 underline decoration-blue-300 underline-offset-4">{showProof ? "Hide proof form" : "Already transferred? Submit proof"}</button>
            </div>}

            {details?.status === "READY" && loadError && <h1 className="text-2xl font-bold tracking-tight">Submit an existing payment</h1>}

            {proofOnlyMessage && <div className="space-y-2">
              <h1 className="text-2xl font-bold tracking-tight">Submit an existing payment</h1>
              <p className="rounded-xl bg-amber-50 p-4 text-sm leading-relaxed text-amber-950">{proofOnlyMessage}</p>
            </div>}

            {canSubmit && (showProof || detailsStatus === "PROOF_ONLY" || loadError) && <form id="payment-proof" aria-labelledby="payment-proof-title" onSubmit={submit} className={"space-y-4 " + (detailsStatus === "READY" ? "border-t border-slate-200 pt-5" : "")}>
              {detailsStatus === "READY" && <h2 id="payment-proof-title" className="text-lg font-bold">Confirm your transfer</h2>}
              {detailsStatus === "PROOF_ONLY" && <h2 id="payment-proof-title" className="sr-only">Confirm your transfer</h2>}
              <label className="block text-sm font-semibold">UPI reference or UTR
                <input ref={proofInput} className={fieldClass} aria-describedby="utr-help" required minLength={6} maxLength={35} pattern="[A-Za-z0-9]+" value={utr} onChange={event => setUtr(event.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} />
                <span id="utr-help" className="mt-1.5 block text-xs font-normal text-slate-600">Find the reference in your UPI app’s transaction details.</span>
              </label>
              <label className="block text-sm font-semibold">Payment screenshot <span className="font-normal text-slate-600">(optional)</span>
                <input type="file" accept="image/png,image/jpeg" onChange={event => setProof(event.target.files?.[0] ?? null)} className="mt-2 block w-full min-w-0 rounded-xl border border-slate-300 p-2 text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:font-semibold file:text-blue-900" />
                <span className="mt-1.5 block text-xs font-normal text-slate-600">PNG or JPEG, up to 2 MB.</span>
              </label>
              <details className="rounded-xl bg-slate-50 px-3.5 py-3 text-sm" onToggle={event => { if (!event.currentTarget.open) setClaimedAmount("") }}>
                <summary className="cursor-pointer font-semibold text-blue-900">Transferred a different amount?</summary>
                <label className="mt-3 block">Amount transferred in rupees
                  <input className={fieldClass} value={claimedAmount} onChange={event => setClaimedAmount(event.target.value)} inputMode="decimal" pattern="[0-9]{1,12}([.][0-9]{1,2})?" maxLength={15} placeholder="0.00" />
                </label>
              </details>
              {proofError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900">{proofError}</p>}
              <button type="submit" disabled={busy} className={buttonClass}>{busy ? "Submitting…" : "Submit for bank review"}</button>
            </form>}

            {stage && <div role="status" className="space-y-5">
              <div className={"rounded-2xl p-5 " + (detailsStatus === "BILLER_PAID" ? "bg-emerald-50" : needsAttention ? "bg-amber-50" : "bg-blue-50")}>
                <h1 className="text-[25px] font-bold leading-tight tracking-tight">{stage.title}</h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-700">{stage.text}</p>
              </div>
              {activity.length > 0 && <dl className="divide-y divide-slate-200 rounded-2xl border border-slate-200 px-4 text-sm">
                {activity.map(([label, value]) => <div key={label} className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-3">
                  <dt className="text-slate-600">{label}</dt><dd className="font-semibold">{value}</dd>
                </div>)}
              </dl>}
              {details?.payerRole !== "LANDLORD" && stage.step >= 2 && <a className={buttonClass} href="/tenant?tab=utilities">Open tenant Utilities</a>}
            </div>}

            {loadError && <p role="alert" className="rounded-xl bg-rose-50 p-3.5 text-sm text-rose-900">{loadError}</p>}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 text-sm">
              <a className="font-semibold text-blue-800! underline! decoration-blue-300 underline-offset-4" href="mailto:support@rentomatic.in">Contact support</a>
              {token && (loadError || stage || detailsStatus === "PROOF_ONLY") && <button type="button" disabled={refreshing} onClick={() => reload.current?.()} className="rounded-md px-2 py-1 font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50">{refreshing ? "Checking…" : "Refresh status"}</button>}
            </div>
          </section>
        </div>
      </div>
    </main>
  </>
}
