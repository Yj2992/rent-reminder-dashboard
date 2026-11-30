import { useEffect, useMemo, useState } from "react"
import axios from "axios"
import Link from "next/link"
import { useRouter } from "next/router"
import { UpiPaymentOptions } from "../../components/UpiPaymentOptions"
import type { TenantPortalInvoice } from "../../lib/contracts"
import {
  OWNER_BACKEND_BASE_URL,
  PAYMENTS_MANUAL_PROOF_PATH,
  PUBLIC_INVOICES_PATH,
  canonicalPaymentStatus,
  isManualPaymentApproved,
  isManualPaymentUnderReview,
  readableManualPaymentStatus,
  resolveInvoiceStatusLabel,
} from "../../lib/sharedRules"

const backendBaseUrl =
  process.env.NEXT_PUBLIC_BACKEND_BASE_URL || OWNER_BACKEND_BASE_URL

type RentUpiCheckout = {
  amountPaise: number
  reference: string
  upiId?: string | null
  uri?: string | null
  qr?: string | null
}

function formatAmount(amountPaise: number, currency: string) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(amountPaise / 100)
}

function paymentMethodLabel(method: string) {
  switch (method) {
    case "UPI":
      return "UPI"
    case "NEFT_RTGS":
      return "NEFT / RTGS"
    default:
      return "Bank transfer"
  }
}

function paymentErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    const responseData = error.response?.data
    if (typeof responseData === "string" && responseData.trim()) {
      return responseData
    }
    if (responseData && typeof responseData === "object" && "message" in responseData) {
      const message = (responseData as { message?: unknown }).message
      if (typeof message === "string" && message.trim()) {
        return message
      }
    }
    return error.message || "Could not start payment. Please try again."
  }

  if (error instanceof Error) {
    return error.message
  }

  return "Could not start payment. Please check your connection and try again."
}

export default function PayPage() {
  const router = useRouter()
  const { tenantId, order_id } = router.query
  const rawToken = Array.isArray(tenantId) ? tenantId[0] : tenantId
  const token = useMemo(() => {
    if (!rawToken) return ""
    const decoded = rawToken
    return decoded
      .replace(/^\{\{1\}\}/, "")
      .replace(/^%7B%7B1%7D%7D/i, "")
      .replace(/^\{\{.*?\}\}/, "")
      .trim()
  }, [rawToken])
  const [loading, setLoading] = useState(true)
  const [loadingQr, setLoadingQr] = useState(false)
  const [checkout, setCheckout] = useState<RentUpiCheckout | null>(null)
  const [uploadingProof, setUploadingProof] = useState(false)
  const [invoice, setInvoice] = useState<TenantPortalInvoice | null>(null)
  const [error, setError] = useState("")
  const [manualMethod, setManualMethod] = useState("UPI")
  const [utr, setUtr] = useState("")
  const [proofFile, setProofFile] = useState<File | null>(null)
  const [partialRupees, setPartialRupees] = useState("")
  const paymentStatus = canonicalPaymentStatus(invoice?.status)
  const manualReviewPending = isManualPaymentUnderReview(invoice?.manualPaymentStatus)
  const manualReviewApproved = isManualPaymentApproved(invoice?.manualPaymentStatus)
  const paid = Boolean(invoice?.alreadyPaid) || manualReviewApproved || paymentStatus === "PAID"
  const statusLabel = resolveInvoiceStatusLabel({
    paymentStatus: invoice?.status,
    manualPaymentStatus: invoice?.manualPaymentStatus,
    alreadyPaid: invoice?.alreadyPaid,
  })
  const manualStatusLabel = readableManualPaymentStatus(invoice?.manualPaymentStatus)
  const amountText = useMemo(
    () => (invoice ? formatAmount(invoice.amount, invoice.currency) : ""),
    [invoice]
  )

  useEffect(() => {
    if (!token) {
      if (router.isReady) {
        setError("This payment link is invalid or no longer available.")
        setLoading(false)
      }
      return
    }
    setCheckout(null)
    if (/^upi_[0-9a-f-]{36}$/i.test(token)) {
      void router.replace({ pathname: "/utility-pay", query: { token } })
      return
    }
    setLoading(true)
    setError("")
    axios
      .get(`${backendBaseUrl}${PUBLIC_INVOICES_PATH}/${encodeURIComponent(token)}`)
      .then((response) => {
        setInvoice(response.data)

        // FI-004: provider return only moves the browser to authoritative status polling.
        if (order_id && typeof order_id === "string") {
          router.push(`/success?invoice=${encodeURIComponent(response.data.invoiceId)}&token=${encodeURIComponent(token)}&order_id=${encodeURIComponent(order_id)}`)
        }
      })
      .catch(() => setError("This payment link is invalid or no longer available."))
      .finally(() => setLoading(false))
  }, [token, order_id, router.isReady])

  async function refreshInvoice() {
    if (!token) return
    setLoading(true)
    setError("")
    try {
      const response = await axios.get(`${backendBaseUrl}${PUBLIC_INVOICES_PATH}/${encodeURIComponent(token)}`)
      setInvoice(response.data)
    } catch {
      setError("This payment link is invalid or no longer available.")
    } finally {
      setLoading(false)
    }
  }

  async function loadCheckout() {
    if (!token || !invoice || !collectible || loadingQr) return
    setLoadingQr(true)
    setError("")
    setCheckout(null)
    try {
      const { data } = await axios.post<RentUpiCheckout>(`${backendBaseUrl}/rent/upi/checkout`, {
        token,
        amount: partialRupees.trim() || undefined,
      })
      setCheckout(data)
    } catch (error) {
      setError(paymentErrorMessage(error))
    } finally {
      setLoadingQr(false)
    }
  }

  async function submitManualProof() {
    if (!token || !invoice || !collectible || uploadingProof || (!utr.trim() && !proofFile)) return
    const formData = new FormData()
    formData.append("token", token)
    formData.append("method", manualMethod)
    if (utr.trim()) formData.append("utr", utr.trim())
    if (proofFile) formData.append("proof", proofFile)
    const claimedAmount = checkout ? (checkout.amountPaise / 100).toFixed(2) : partialRupees.trim()
    if (claimedAmount) formData.append("claimedAmount", claimedAmount)

    setUploadingProof(true)
    setError("")
    try {
      await axios.post(`${backendBaseUrl}${PAYMENTS_MANUAL_PROOF_PATH}`, formData)
      setCheckout(null)
      setProofFile(null)
      setUtr("")
      setPartialRupees("")
      setInvoice((current) => current && ({ ...current, manualPaymentStatus: "SUBMITTED", manualPaymentMethod: manualMethod }))
      await refreshInvoice()
    } catch (error) {
      setError(paymentErrorMessage(error))
    } finally {
      setUploadingProof(false)
    }
  }

  const isUtilityBill = Boolean(
    invoice?.invoiceNumber?.startsWith("EBILL-") ||
    invoice?.invoiceNumber?.startsWith("UTIL-") ||
    token.startsWith("util_")
  )
  const collectible = Boolean(invoice && !isUtilityBill && !paid && !manualReviewPending &&
    invoice.amount > 0 && !["DRAFT", "CANCELLED", "SUPERSEDED"].includes(paymentStatus))

  if (loading) {
    return (
      <main className="min-h-screen bg-[#f4f7fb] px-4 py-6 text-[#182133]">
        <div className="mx-auto flex min-h-[calc(100vh-3rem)] w-full max-w-3xl items-center justify-center">
          <div className="w-full max-w-md rounded-3xl border border-[#d8e1ee] bg-white p-8 shadow-sm">
            <div className="mb-5 h-3 w-28 rounded-full bg-[#e8eef6]" />
            <div className="mb-3 h-8 w-3/4 rounded-xl bg-[#eff6ff]" />
            <div className="mb-6 h-4 w-1/2 rounded bg-[#f4f7fb]" />
            <div className="space-y-3 rounded-2xl border border-[#e8eef6] bg-[#f8fafd] p-4">
              <div className="h-4 w-full rounded bg-[#e2eaf5]" />
              <div className="h-4 w-5/6 rounded bg-[#e2eaf5]" />
              <div className="h-4 w-2/3 rounded bg-[#e2eaf5]" />
            </div>
            <p className="mt-5 text-sm text-[#60708d] text-center font-medium">Loading secure invoice…</p>
          </div>
        </div>
      </main>
    )
  }

  if (error && !invoice) {
    return (
      <main className="min-h-screen bg-[#f4f7fb] px-4 py-6 text-[#182133]">
        <div className="mx-auto flex min-h-[calc(100vh-3rem)] w-full max-w-3xl items-center justify-center">
          <section className="w-full max-w-md rounded-3xl border border-[#f8c8c2] bg-white p-8 text-center shadow-lg">
            <p className="mb-3 text-xs font-bold uppercase tracking-wider text-[#c53b27]">Payment link unavailable</p>
            <h1 className="text-2xl font-extrabold text-[#182133]">This link cannot be opened</h1>
            <p className="mt-3 text-sm text-[#60708d]">{error}</p>
            <button
              onClick={refreshInvoice}
              className="mt-6 w-full rounded-2xl bg-[#1f6ad8] px-4 py-3.5 font-bold text-white transition hover:bg-[#1756b5] shadow-xs active:scale-[0.99]"
            >
              Try again
            </button>
            <p className="mt-4 text-xs text-[#7384a2]">Ask the property manager to resend the latest payment link.</p>
          </section>
        </div>
      </main>
    )
  }

  if (!invoice) return null

  return (
    <main className="min-h-screen bg-[#f4f7fb] text-[#182133]">
      <header className="border-b border-[#d8e1ee] bg-white sticky top-0 z-30 shadow-2xs">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1f6ad8] font-bold text-white shadow-xs">
              {isUtilityBill ? "🎛️" : "R"}
            </span>
            <div>
              <p className="text-base font-bold text-[#182133] leading-tight">
                {isUtilityBill ? (invoice.companyName || "Utility Board") : (invoice.companyName || "Rentomatic")}
              </p>
              <p className="text-xs text-[#60708d]">
                {isUtilityBill ? "Rentomatic utility checkout" : "Secure Rent & Property Desk"}
              </p>
            </div>
          </div>
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
            isUtilityBill
              ? "border-[#bfdbfe] bg-[#eff6ff] text-[#1e40af]"
              : "border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]"
          }`}>
            <span className={`h-2 w-2 rounded-full ${isUtilityBill ? "bg-[#1f6ad8]" : "bg-[#15803d]"}`} />
            {isUtilityBill ? "Secure checkout" : "Rent UPI payment"}
          </span>
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-5xl gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[1fr_380px]">
        <section className="rounded-3xl border border-[#d8e1ee] bg-white p-6 sm:p-7 shadow-xs">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <span className="inline-block text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-lg bg-[#eff6ff] text-[#1f6ad8] border border-[#bfdbfe]">
                {isUtilityBill ? "Utility Bill" : (invoice.invoiceNumber || "Rent Statement")}
              </span>
              <h1 className="mt-2.5 text-3xl font-extrabold tracking-tight text-[#182133]">
                {invoice.tenantName || "Valued Customer"}
              </h1>
              <p className="mt-1.5 text-sm font-medium text-[#60708d]">
                {isUtilityBill ? "Biller: " : "Payee: "}
                <span className="font-semibold text-[#182133]">{invoice.companyName || "Rentomatic"}</span>
              </p>
              {invoice.tenantEmail && (
                <p className="mt-1 text-xs text-[#60708d]">{invoice.tenantEmail}</p>
              )}
            </div>
            <div
              className={`w-fit rounded-full px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider ${
                paid
                  ? "bg-[#dcfce7] text-[#15803d] border border-[#86efac]"
                  : statusLabel === "Under review"
                  ? "bg-[#eff6ff] text-[#1e40af] border border-[#bfdbfe]"
                  : statusLabel === "Failed"
                  ? "bg-[#fee2e2] text-[#dc2626] border border-[#fca5a5]"
                  : "bg-[#fffbeb] text-[#b45309] border border-[#fde68a]"
              }`}
            >
              {paid ? (isUtilityBill ? "Payment collected" : "✓ SETTLED & PAID") : statusLabel}
            </div>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <InfoTile label="Total Payable" value={amountText} strong />
            <InfoTile label="Due Date" value={invoice.dueDate || "Due on presentation"} />
            <InfoTile label={isUtilityBill ? "Bill reference" : "Invoice Ref"} value={isUtilityBill ? invoice.invoiceNumber || "Utility bill" : invoice.invoiceId} compact />
          </div>

          <div className="mt-6 rounded-2xl border border-[#d8e8fe] bg-gradient-to-br from-[#f8fafd] to-[#f0f7ff] p-5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#1e40af]">
              {isUtilityBill ? "How your utility payment works" : "Payment Verification Steps"}
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <TrustStep
                title={isUtilityBill ? "1. Review bill" : "1. Review Amount"}
                text={isUtilityBill ? "Check the provider, amount and due date." : "Check monthly rent & details."}
                active
              />
              <TrustStep
                title={isUtilityBill ? "2. Pay securely" : "2. Choose Method"}
                text={isUtilityBill ? "Your payment is collected by Rentomatic." : "Scan the UPI QR or use the listed bank account."}
                active={!paid && !manualReviewPending}
              />
              <TrustStep
                title={isUtilityBill ? "3. Provider confirmation" : paid ? "Receipt" : manualReviewPending ? "Owner Review" : "Receipt"}
                text={
                  isUtilityBill
                    ? "Rentomatic approves the bill. Track provider confirmation in Utilities."
                    : paid
                    ? "Open your paid rent receipt."
                    : manualReviewPending
                    ? "Proof under landlord verification."
                    : "Submit your transfer reference or screenshot for owner review."
                }
                active={paid || manualReviewPending}
              />
            </div>
          </div>

          {error && (
            <div className="mt-5 rounded-2xl border border-[#f8c8c2] bg-[#feece9] p-4 text-sm text-[#c53b27]">
              {error}
            </div>
          )}
        </section>

        <aside className="rounded-3xl border border-[#d8e1ee] bg-white p-6 sm:p-7 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-[#1f6ad8]">
            {isUtilityBill ? "Total Utility Bill" : "Amount Payable"}
          </p>
          <p className="mt-2 text-4xl font-extrabold text-[#182133] tracking-tight">{amountText}</p>
          <p className="mt-2 text-xs text-[#60708d] leading-relaxed">
            {isUtilityBill
              ? "Your payment is collected first. A utility confirmation is available after platform approval and provider success."
              : "Your landlord checks the bank credit before recording your payment."}
          </p>

          {collectible && (
            <label className="mt-5 block text-xs font-bold uppercase tracking-wider text-[#60708d]">
              Pay a partial amount (optional)
              <input
                type="number"
                min="0.01"
                max={invoice.amount / 100}
                step="0.01"
                value={partialRupees}
                disabled={loadingQr || uploadingProof}
                onChange={(event) => {
                  setPartialRupees(event.target.value)
                  setCheckout(null)
                }}
                placeholder={`Full balance ${amountText}`}
                className="mt-2 w-full rounded-2xl border border-[#d7e1ef] px-4 py-2.5 text-sm font-medium text-[#182133] outline-none focus:border-[#1f6ad8] focus:ring-2 focus:ring-[#d9e8ff]"
              />
              <span className="mt-1 block text-[11px] font-normal text-[#8091a5]">Leave blank to pay the full balance.</span>
            </label>
          )}

          {manualStatusLabel && !paid && !manualReviewPending && (
            <div className="mt-5 rounded-2xl border border-[#dbe4f0] bg-[#f8fbff] p-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#60708d]">Manual Verification</p>
              <p className="mt-1 font-semibold text-[#182133]">{manualStatusLabel}</p>
              {invoice?.manualPaymentMethod && (
                <p className="mt-1 text-xs text-[#60708d]">Method: {paymentMethodLabel(invoice.manualPaymentMethod)}</p>
              )}
              {invoice?.manualPaymentReviewNote && (
                <p className="mt-2 text-xs text-[#60708d] bg-white p-2.5 rounded-xl border border-[#e2ebf6]">{invoice.manualPaymentReviewNote}</p>
              )}
              {manualReviewPending && (
                <button
                  type="button"
                  onClick={refreshInvoice}
                  className="mt-3 w-full rounded-xl border border-[#bfdbfe] bg-white px-3 py-2 text-xs font-bold text-[#1f6ad8] transition hover:bg-[#eff6ff]"
                >
                  Refresh status
                </button>
              )}
            </div>
          )}

          <div className="mt-6 space-y-3">
            {invoice.publicUrl && (
              <a
                href={invoice.publicUrl}
                target="_blank"
                rel="noreferrer"
                className="block w-full rounded-2xl border border-[#d8e1ee] bg-[#f8fbff] px-4 py-3 text-center text-sm font-bold text-[#1f6ad8] transition hover:bg-[#eff6ff] hover:border-[#bfdbfe]"
              >
                {paid ? "📄 View Verified Receipt PDF" : "📄 View Statement PDF"}
              </a>
            )}

            {isUtilityBill && !paid && <Link href="/tenant?tab=utilities" className="block text-center font-semibold text-blue-700 underline">Open Utilities for a current UPI payment link</Link>}
          </div>

          {collectible && (
            <div className="mt-6 space-y-4">
              {!checkout && <button type="button" disabled={loadingQr} onClick={loadCheckout}
                className="w-full rounded-2xl bg-[#1f6ad8] px-4 py-3 text-sm font-bold text-white hover:bg-[#1756b5] disabled:opacity-60">
                {loadingQr ? "Preparing QR…" : "Show UPI QR"}
              </button>}
              {checkout?.uri && checkout.qr && checkout.upiId && (
                <div className="space-y-3">
                  <p className="text-sm font-semibold">Transfer {formatAmount(checkout.amountPaise, invoice.currency)}</p>
                  <UpiPaymentOptions uri={checkout.uri} qr={checkout.qr} upiId={checkout.upiId} />
                  <p className="text-center text-xs text-[#60708d]">Payment reference {checkout.reference}</p>
                </div>
              )}
              {checkout && !checkout.uri && (
                <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                  {invoice.accountNumber && invoice.ifsc
                    ? "A QR is unavailable for this account. You can use the bank details below."
                    : "Ask your landlord for UPI or bank details before transferring."}
                </p>
              )}
              {invoice.accountNumber && invoice.ifsc && (
                <details className="rounded-xl border border-[#d8e1ee] p-3 text-sm">
                  <summary className="cursor-pointer font-semibold">Bank transfer details</summary>
                  <dl className="mt-3 space-y-2 break-all">
                    <div><dt className="inline font-semibold">Bank </dt><dd className="inline">{invoice.bankName || "—"}</dd></div>
                    <div><dt className="inline font-semibold">Account </dt><dd className="inline">{invoice.accountNumber}</dd></div>
                    <div><dt className="inline font-semibold">IFSC </dt><dd className="inline">{invoice.ifsc}</dd></div>
                  </dl>
                </details>
              )}

              <form onSubmit={(event) => { event.preventDefault(); void submitManualProof() }}
                className="space-y-3 rounded-2xl border border-[#d8e1ee] bg-[#f8fafd] p-4">
                <h2 className="text-base font-bold">Already transferred?</h2>
                <p className="text-xs leading-relaxed text-[#60708d]">Enter the amount you transferred above and submit the bank reference, a screenshot, or both.</p>
                {invoice.accountNumber && invoice.ifsc && <label className="block text-xs font-bold">
                  Payment method
                  <select value={manualMethod} onChange={(event) => setManualMethod(event.target.value)}
                    className="mt-1.5 block w-full rounded-xl border border-[#d8e1ee] bg-white px-3 py-2 text-sm">
                    <option value="UPI">UPI</option>
                    <option value="NEFT_RTGS">Bank transfer</option>
                  </select>
                </label>}
                <label className="block text-xs font-bold">
                  Transfer reference (UTR)
                  <input value={utr} maxLength={35} autoComplete="off"
                    onChange={(event) => setUtr(event.target.value)}
                    className="mt-1.5 block w-full rounded-xl border border-[#d8e1ee] bg-white px-3 py-2 text-sm" />
                </label>
                <label className="block text-xs font-bold">
                  Payment screenshot (PNG or JPEG, up to 2 MB)
                  <input type="file" accept="image/png,image/jpeg" onChange={(event) => setProofFile(event.target.files?.[0] || null)}
                    className="mt-1.5 block w-full rounded-xl border border-[#d8e1ee] bg-white px-3 py-2 text-xs" />
                </label>
                <button type="submit" disabled={uploadingProof || (!utr.trim() && !proofFile)}
                  className="w-full rounded-xl bg-[#1f6ad8] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#1756b5] disabled:opacity-60">
                  {uploadingProof ? "Submitting proof…" : "Submit payment proof"}
                </button>
              </form>
            </div>
          )}

          {!paid && manualReviewPending && (
            <div className="mt-6 rounded-2xl border border-[#bfdbfe] bg-[#eff6ff] p-4">
              <p className="text-sm font-bold text-[#1e40af]">Payment proof submitted</p>
              <p className="mt-1.5 text-xs text-[#475569]">
                Your {paymentMethodLabel(invoice.manualPaymentMethod || manualMethod)} proof is awaiting a bank credit check.
                Check the status here before making another transfer.
              </p>
              <button
                type="button"
                onClick={refreshInvoice}
                className="mt-3 w-full rounded-xl bg-[#1f6ad8] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#1756b5] shadow-xs"
              >
                Check latest status
              </button>
            </div>
          )}
        </aside>
      </div>
    </main>
  )
}

function InfoTile({
  label,
  value,
  strong = false,
  compact = false,
}: {
  label: string
  value: string
  strong?: boolean
  compact?: boolean
}) {
  return (
    <div className="rounded-2xl border border-[#d8e1ee] bg-[#f8fafd] p-4">
      <p className="text-[10px] font-bold uppercase tracking-wider text-[#60708d]">{label}</p>
      <p className={`mt-1.5 break-words ${strong ? "text-xl font-extrabold text-[#182133]" : "font-bold text-[#182133]"} ${compact ? "text-xs font-mono text-[#1f6ad8]" : ""}`}>
        {value}
      </p>
    </div>
  )
}

function TrustStep({ title, text, active }: { title: string; text: string; active: boolean }) {
  return (
    <div className="rounded-xl bg-white border border-[#d8e1ee] p-3.5 shadow-2xs">
      <div className="flex items-center gap-2">
        <span className={`h-2.5 w-2.5 rounded-full ${active ? "bg-[#1f6ad8]" : "bg-[#cbd5e1]"}`} />
        <p className="text-xs font-bold text-[#182133]">{title}</p>
      </div>
      <p className="mt-1.5 text-[11px] text-[#60708d] leading-relaxed">{text}</p>
    </div>
  )
}
