import Head from "next/head"
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"

export const checkoutFieldClass = "mt-2 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-sm outline-none placeholder:text-slate-500 focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
export const checkoutButtonClass = "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1c55cf] px-4 py-3 text-sm font-semibold text-white! transition hover:bg-[#1748b1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:opacity-50"
export const checkoutProofToggleClass = "block w-full text-center text-sm font-semibold text-blue-800 underline decoration-blue-300 underline-offset-4"

const checkoutCurrency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" })
const calendar = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
const clock = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })

export const formatCheckoutRupees = (amount: number) => checkoutCurrency.format(amount)

export function formatCheckoutDate(value: string | null | undefined, includeTime = false) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.valueOf()) ? null : (includeTime ? clock : calendar).format(date)
}

type Rows = Array<[label: string, value: string | null | undefined]>

export function PaymentCheckout({
  title, label, amount, rows, steps, step = 0, needsAttention = false, loadError, refreshing, onRefresh, children,
}: {
  title: string
  label: string
  amount: string | null
  rows?: Rows
  steps: [string, string, string, string]
  step?: number
  needsAttention?: boolean
  loadError?: string
  refreshing?: boolean
  onRefresh?: () => void
  children: ReactNode
}) {
  return <>
    <Head>
      <title>{title} · Rentomatic</title>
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
              <p className="text-sm font-medium text-sky-100">{label}</p>
              {amount && <p className="mt-1.5 break-words text-4xl font-bold tracking-tight tabular-nums sm:text-5xl">{amount}</p>}
            </div>
            {rows && <>
              <dl className="mb-6 space-y-3 text-sm sm:mb-8">
                {rows.map(([name, value]) => value && <div key={name} className="grid grid-cols-[auto_minmax(0,1fr)] gap-4">
                  <dt className="text-slate-300">{name}</dt>
                  <dd className={"text-right font-medium " + (name === "Payment reference" ? "break-all font-mono text-xs" : "break-words")}>{value}</dd>
                </div>)}
              </dl>
              <ol aria-label="Payment progress" className="grid grid-cols-4 gap-1 border-t border-white/15 pt-5 sm:gap-2">
                {steps.map((name, index) => <li key={name} aria-current={step === index ? "step" : undefined} className="min-w-0 space-y-2">
                  <span aria-hidden className={"block h-1 rounded-full " + (step === index && needsAttention ? "bg-amber-300" : index <= step ? "bg-sky-300" : "bg-slate-600")} />
                  <span className={"block text-[11px] leading-snug " + (index <= step ? "font-semibold text-white" : "text-slate-300")}>{name}</span>
                </li>)}
              </ol>
            </>}
          </aside>

          <section aria-label={title} className="min-w-0 space-y-6 p-5 sm:p-8 lg:p-9">
            {children}
            {loadError && <p role="alert" className="rounded-xl bg-rose-50 p-3.5 text-sm text-rose-900">{loadError}</p>}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 text-sm">
              <a className="font-semibold text-blue-800! underline! decoration-blue-300 underline-offset-4" href="mailto:support@rentomatic.in">Contact support</a>
              {onRefresh && <button type="button" disabled={refreshing} onClick={onRefresh} className="rounded-md px-2 py-1 font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50">{refreshing ? "Checking…" : "Refresh status"}</button>}
            </div>
          </section>
        </div>
      </div>
    </main>
  </>
}

export function PaymentCheckoutLoading({ title, loadError }: { title: string; loadError?: string }) {
  return <div className="space-y-3">
    <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
    {!loadError && <p role="status" className="text-sm text-slate-600">Checking your payment link…</p>}
  </div>
}

export function PaymentCheckoutStatus({
  title, text, tone = "blue", activity = [], children,
}: {
  title: string
  text: string
  tone?: "blue" | "green" | "amber"
  activity?: Rows
  children?: ReactNode
}) {
  const rows = activity.filter(([, value]) => value)
  const background = { blue: "bg-blue-50", green: "bg-emerald-50", amber: "bg-amber-50" }[tone]
  return <div role="status" className="space-y-5">
    <div className={"rounded-2xl p-5 " + background}>
      <h1 className="text-[25px] font-bold leading-tight tracking-tight">{title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-700">{text}</p>
    </div>
    {rows.length > 0 && <dl className="divide-y divide-slate-200 rounded-2xl border border-slate-200 px-4 text-sm">
      {rows.map(([name, value]) => <div key={name} className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-3">
        <dt className="text-slate-600">{name}</dt><dd className="font-semibold">{value}</dd>
      </div>)}
    </dl>}
    {children}
  </div>
}

export type CheckoutPaymentProof = {
  utr: string
  proof: File | null
  claimedAmount: string
  method: "UPI" | "NEFT_RTGS"
}

export function CheckoutProofForm({
  onSubmit, getError, allowScreenshotOnly = false, allowBankTransfer = false, autoFocus = false, standalone = false,
}: {
  onSubmit: (data: CheckoutPaymentProof) => Promise<void>
  getError: (error: unknown) => string
  allowScreenshotOnly?: boolean
  allowBankTransfer?: boolean
  autoFocus?: boolean
  standalone?: boolean
}) {
  const [utr, setUtr] = useState("")
  const [proof, setProof] = useState<File | null>(null)
  const [method, setMethod] = useState<CheckoutPaymentProof["method"]>("UPI")
  const [claimedAmount, setClaimedAmount] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const proofInput = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)

  useEffect(() => {
    if (autoFocus) proofInput.current?.focus()
  }, [autoFocus])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current) return
    setError("")
    const reference = utr.trim()
    if (!reference && (!allowScreenshotOnly || !proof)) {
      setError(allowScreenshotOnly ? "Enter a transfer reference or add a screenshot." : "Enter the UPI reference or UTR.")
      return
    }
    if (proof && (proof.size > 2_000_000 || !["image/png", "image/jpeg"].includes(proof.type))) {
      setError("Choose a PNG or JPEG image under 2 MB.")
      return
    }
    submitting.current = true
    setBusy(true)
    try {
      await onSubmit({ utr: reference, proof, claimedAmount: claimedAmount.trim(), method })
    } catch (error) {
      setError(getError(error))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return <form id="payment-proof" aria-labelledby="payment-proof-title" onSubmit={submit} className={"space-y-4 " + (standalone ? "" : "border-t border-slate-200 pt-5")}>
    <h2 id="payment-proof-title" className={standalone ? "sr-only" : "text-lg font-bold"}>Confirm your transfer</h2>
    {allowBankTransfer && <label className="block text-sm font-semibold">Payment method
      <select className={checkoutFieldClass} value={method} onChange={event => setMethod(event.target.value === "NEFT_RTGS" ? "NEFT_RTGS" : "UPI")}>
        <option value="UPI">UPI</option>
        <option value="NEFT_RTGS">Bank transfer</option>
      </select>
    </label>}
    <label className="block text-sm font-semibold">
      {method === "UPI" ? "UPI reference or UTR" : "Bank transfer reference"}
      <input ref={proofInput} className={checkoutFieldClass} aria-describedby="utr-help" required={!allowScreenshotOnly} minLength={6} maxLength={35} pattern="[A-Za-z0-9]+" value={utr} onChange={event => setUtr(event.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} />
      <span id="utr-help" className="mt-1.5 block text-xs font-normal text-slate-600">
        {allowScreenshotOnly ? "Enter the reference, add a screenshot, or do both." : "Find the reference in your UPI app’s transaction details."}
      </span>
    </label>
    <label className="block text-sm font-semibold">Payment screenshot <span className="font-normal text-slate-600">(optional)</span>
      <input type="file" accept="image/png,image/jpeg" onChange={event => setProof(event.target.files?.[0] ?? null)} className="mt-2 block w-full min-w-0 rounded-xl border border-slate-300 p-2 text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:font-semibold file:text-blue-900" />
      <span className="mt-1.5 block text-xs font-normal text-slate-600">PNG or JPEG, up to 2 MB.</span>
    </label>
    <details className="rounded-xl bg-slate-50 px-3.5 py-3 text-sm" onToggle={event => { if (!event.currentTarget.open) setClaimedAmount("") }}>
      <summary className="cursor-pointer font-semibold text-blue-900">Transferred a different amount?</summary>
      <label className="mt-3 block">Amount transferred in rupees
        <input className={checkoutFieldClass} value={claimedAmount} onChange={event => setClaimedAmount(event.target.value)} inputMode="decimal" pattern="[0-9]{1,12}([.][0-9]{1,2})?" maxLength={15} placeholder="0.00" />
      </label>
    </details>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900">{error}</p>}
    <button type="submit" disabled={busy} className={checkoutButtonClass}>{busy ? "Submitting…" : "Submit for bank review"}</button>
  </form>
}
