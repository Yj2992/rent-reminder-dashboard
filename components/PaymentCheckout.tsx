import Head from "next/head"
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"

import { preparePaymentProofImage } from "../lib/paymentProofImage"

import styles from "./PaymentCheckout.module.css"

export const checkoutFieldClass = styles.field
export const checkoutButtonClass = styles.primaryButton
export const checkoutProofToggleClass = styles.secondaryButton
export const checkoutDisclosureClass = styles.disclosure
export const checkoutHeadingClass = styles.heading
export const checkoutTextActionClass = styles.textAction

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

function CheckoutSummaryRows({ rows }: { rows: Rows }) {
  return <dl className={styles.summaryRows}>
    {rows.map(([name, value]) => value && <div key={name} className={styles.summaryRow}>
      <dt>{name}</dt>
      <dd className={name === "Payment reference" ? styles.reference : undefined}>{value}</dd>
    </div>)}
  </dl>
}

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
    <main className={styles.page}>
      <div className={styles.frame}>
        <header className={styles.header}>
          <div className={styles.brand}>
            <span aria-hidden className={styles.brandMark}>R</span>
            <span>Rentomatic</span>
          </div>
          <a className={styles.textAction} href="mailto:support@rentomatic.in">Contact support</a>
        </header>

        <div className={styles.card}>
          <aside aria-label="Payment summary" className={styles.summary}>
            <div className={styles.total}>
              <p className={styles.totalLabel}>{label}</p>
              {amount && <p className={styles.amount}>{amount}</p>}
            </div>
            {rows && <>
              <div className={styles.desktopSummary}><CheckoutSummaryRows rows={rows} /></div>
              <details className={styles.mobileSummary}>
                <summary>Payment details</summary>
                <CheckoutSummaryRows rows={rows} />
              </details>
              <ol aria-label="Payment progress" className={styles.steps}>
                {steps.map((name, index) => {
                  const active = step === index
                  const state = index < step || (active && index === steps.length - 1)
                    ? "complete"
                    : active ? (needsAttention ? "attention" : "active") : "upcoming"
                  return <li key={name} aria-current={active ? "step" : undefined} data-state={state} className={styles.step}>
                    <span aria-hidden className={styles.stepMarker}>{state === "complete" ? "✓" : state === "attention" ? "!" : null}</span>
                    <span>{name}</span>
                  </li>
                })}
              </ol>
            </>}
          </aside>

          <section aria-label={title} className={styles.content}>
            {children}
            {loadError && <p role="alert" className={styles.error}>{loadError}</p>}
            {onRefresh && <div className={styles.footer}>
              <button type="button" disabled={refreshing} onClick={onRefresh} className={styles.textAction}>{refreshing ? "Checking…" : "Refresh status"}</button>
            </div>}
          </section>
        </div>
      </div>
    </main>
  </>
}

export function PaymentCheckoutLoading({ title, loadError }: { title: string; loadError?: string }) {
  return <div>
    <h1 className={styles.heading}>{title}</h1>
    {!loadError && <p role="status" className={styles.description}>Checking your payment link…</p>}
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
  const marker = { blue: "·", green: "✓", amber: "!" }[tone]
  return <div role="status" className="space-y-4">
    <div className={styles.status} data-tone={tone}>
      <span aria-hidden className={styles.statusMark}>{marker}</span>
      <h1 className={styles.heading}>{title}</h1>
      <p className={styles.description}>{text}</p>
    </div>
    {rows.length > 0 && <dl className={styles.activity}>
      {rows.map(([name, value]) => <div key={name}>
        <dt>{name}</dt><dd>{value}</dd>
      </div>)}
    </dl>}
    {children}
  </div>
}

export type CheckoutPaymentProof = {
  utr: string
  proof: File | null
  claimedAmount: string
  method: "UPI" | "NEFT_RTGS" | "CHEQUE"
  chequeNumber?: string
}

export function CheckoutProofForm({
  onSubmit, getError, allowScreenshotOnly = false, allowBankTransfer = false, cheque = false, autoFocus = false, standalone = false,
}: {
  onSubmit: (data: CheckoutPaymentProof) => Promise<void>
  getError: (error: unknown) => string
  allowScreenshotOnly?: boolean
  allowBankTransfer?: boolean
  cheque?: boolean
  autoFocus?: boolean
  standalone?: boolean
}) {
  const [reference, setReference] = useState("")
  const [proof, setProof] = useState<File | null>(null)
  const [method, setMethod] = useState<CheckoutPaymentProof["method"]>("UPI")
  const [claimedAmount, setClaimedAmount] = useState("")
  const [stage, setStage] = useState<"preparing" | "submitting" | null>(null)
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
    const paymentReference = reference.trim()
    const amount = claimedAmount.trim()
    if (cheque && (!/^[0-9]{6}$/.test(paymentReference) || !proof || Number(amount) <= 0)) {
      setError("Enter the six-digit cheque number and amount, and attach a cheque photo.")
      return
    }
    if (!cheque && !paymentReference && (!allowScreenshotOnly || !proof)) {
      setError(allowScreenshotOnly ? "Enter a transfer reference or add a screenshot." : "Enter the UPI reference or UTR.")
      return
    }
    submitting.current = true
    setStage(proof ? "preparing" : "submitting")
    try {
      let upload = proof
      if (proof) {
        try {
          upload = await preparePaymentProofImage(proof)
        } catch {
          setError("This image couldn’t be prepared. Try a JPEG or PNG photo or screenshot.")
          return
        }
      }
      setStage("submitting")
      await onSubmit({
        utr: cheque ? "" : paymentReference,
        chequeNumber: cheque ? paymentReference : undefined,
        proof: upload,
        claimedAmount: amount,
        method: cheque ? "CHEQUE" : method,
      })
    } catch (error) {
      setError(getError(error))
    } finally {
      submitting.current = false
      setStage(null)
    }
  }

  return <form id="payment-proof" aria-labelledby="payment-proof-title" onSubmit={submit} className={styles.proof}>
    <h2 id="payment-proof-title" className={standalone ? "sr-only" : styles.proofTitle}>{cheque ? "Submit cheque details" : "Confirm your transfer"}</h2>
    {cheque && <p className={styles.helpText}>Give the physical cheque to your landlord. They’ll confirm the payment after it clears in their bank.</p>}
    {!cheque && allowBankTransfer && <label className={styles.proofLabel}>Payment method
      <select className={checkoutFieldClass} value={method} onChange={event => setMethod(event.target.value === "NEFT_RTGS" ? "NEFT_RTGS" : "UPI")}>
        <option value="UPI">UPI</option>
        <option value="NEFT_RTGS">Bank transfer (NEFT / RTGS)</option>
      </select>
    </label>}
    <label className={styles.proofLabel}>
      {cheque ? "Cheque number (CN)" : method === "UPI" ? "UPI reference or UTR" : "NEFT / RTGS reference (UTR)"}
      <input ref={proofInput} className={checkoutFieldClass} aria-describedby="payment-reference-help"
        required={cheque || !allowScreenshotOnly} minLength={6} maxLength={cheque ? 6 : 35}
        pattern={cheque ? "[0-9]{6}" : "[A-Za-z0-9]+"} inputMode={cheque ? "numeric" : undefined}
        value={reference} onChange={event => setReference(event.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} />
      <span id="payment-reference-help" className={styles.helpText}>
        {cheque ? "Enter the six digits printed on the cheque, including any leading zeros." :
          allowScreenshotOnly ? "Enter the reference, add a screenshot, or do both." : "Find the reference in your UPI app’s transaction details."}
      </span>
    </label>
    <label className={styles.proofLabel}>
      {cheque ? "Cheque photo" : <>Payment screenshot <span className="font-normal text-slate-600">(optional)</span></>}
      <input type="file" required={cheque} accept="image/*,.heic,.heif" disabled={stage !== null} onChange={event => setProof(event.target.files?.[0] ?? null)} className={styles.file} />
      <span className={styles.helpText}>Larger photos are resized automatically before upload.</span>
    </label>
    {cheque ? <label className={styles.proofLabel}>Amount written on the cheque in rupees
      <input className={checkoutFieldClass} value={claimedAmount} onChange={event => setClaimedAmount(event.target.value)}
        inputMode="decimal" pattern="[0-9]{1,12}([.][0-9]{1,2})?" maxLength={15} placeholder="0.00" required />
    </label> : <details className={styles.disclosure} onToggle={event => { if (!event.currentTarget.open) setClaimedAmount("") }}>
      <summary className="cursor-pointer font-semibold text-blue-900">Transferred a different amount?</summary>
      <label className="mt-3 block">Amount transferred in rupees
        <input className={checkoutFieldClass} value={claimedAmount} onChange={event => setClaimedAmount(event.target.value)} inputMode="decimal" pattern="[0-9]{1,12}([.][0-9]{1,2})?" maxLength={15} placeholder="0.00" />
      </label>
    </details>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    <button type="submit" disabled={stage !== null} className={checkoutButtonClass}>{stage === "preparing" ? "Preparing image…" : stage === "submitting" ? "Submitting…" : cheque ? "Submit cheque for review" : "Submit for bank review"}</button>
  </form>
}
