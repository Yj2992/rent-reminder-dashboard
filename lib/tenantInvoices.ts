export type TenantInvoice = {
  id: string
  invoice_number?: string
  source_type?: string
  due_date?: string
  billing_month?: string
  created_at?: string
  amount: number
  paid_amount?: number
  credited_amount?: number
  refunded_amount?: number
  late_fee_paise?: number
  grace_period_days?: number
  status: string
  manual_payment_status?: string
  payment_token?: string
}

export const tenantMoney = (paise: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: paise % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 }).format(paise / 100)

const monthFormatter = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })
const dateFormatter = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })

function invoiceDate(value?: string) {
  const text = value?.trim()
  if (!text) return
  // The dashboard returns ISO dates and older invoices used English day-month-year.
  if (!/^(?:\d{4}-\d{2}(?:-\d{2}(?:T.+)?)?|\d{1,2} [A-Za-z]{3} \d{4})$/.test(text)) return
  const date = new Date(/^\d{1,2} /.test(text) ? `${text} UTC` : text)
  return Number.isNaN(date.getTime()) ? undefined : date
}

export function formatTenantDate(value?: string) {
  const date = invoiceDate(value)
  return date ? dateFormatter.format(date) : value || ""
}

export function invoiceBillingMonth(invoice: TenantInvoice) {
  const date = invoiceDate(invoice.billing_month) || invoiceDate(invoice.due_date)
  return date?.toISOString().slice(0, 7) || ""
}

export function billingMonthLabel(month: string) {
  return month ? monthFormatter.format(new Date(`${month}-01T00:00:00Z`)) : "Billing month unavailable"
}

const payableStatuses = new Set(["ISSUED", "PARTIALLY_PAID", "OVERDUE", "PENDING", "UNPAID", "PAYMENT_FAILED"])
const reviewStatuses = new Set(["SUBMITTED", "PAYMENT_PENDING", "REVIEW_REQUIRED"])

export function summarizeTenantInvoice(invoice: TenantInvoice) {
  const status = invoice.status
  const total = invoice.amount + (invoice.late_fee_paise || 0)
  const remaining = Math.max(0, total - (invoice.paid_amount || 0) - (invoice.credited_amount || 0))
  const paid = status === "PAID"
  const review = !paid && (
    reviewStatuses.has(status) ||
    (payableStatuses.has(status) && ["SUBMITTED", "DECLINED"].includes(invoice.manual_payment_status || ""))
  )
  const open = remaining > 0 && (payableStatuses.has(status) || reviewStatuses.has(status))
  const declined = review && invoice.manual_payment_status === "DECLINED"
  const partial = status === "PARTIALLY_PAID" || (open && (invoice.paid_amount || 0) > 0)
  const label = paid ? "Paid" : declined ? "Proof needs attention" : review ? (
    invoice.manual_payment_status === "SUBMITTED" || status === "SUBMITTED" ? "Proof under review" : "Payment under review"
  ) : status === "OVERDUE" ? "Overdue" : partial ? "Partially paid" : status === "PAYMENT_FAILED" ? "Payment failed" :
    open ? "Due" : status ? status.replace(/_/g, " ").toLowerCase().replace(/^./, (letter) => letter.toUpperCase()) : "Status unavailable"
  const tone = paid ? "green" : status === "CANCELLED" || status === "SUPERSEDED" ? "neutral" :
    status === "OVERDUE" && !review ? "rose" : review || status === "PAYMENT_FAILED" ? "amber" : "blue"
  const checkoutLabel = paid ? "View receipt" : review ? "View payment status" : open ? "Open checkout" : null
  return { paid, open, review, partial, label, tone, total, balance: open ? remaining : 0, checkoutLabel }
}

export function tenantInvoiceGroups(invoices: TenantInvoice[]) {
  const grouped = new Map<string, TenantInvoice[]>()
  for (const invoice of invoices) {
    const month = invoiceBillingMonth(invoice)
    const existing = grouped.get(month)
    if (existing) existing.push(invoice)
    else grouped.set(month, [invoice])
  }
  return [...grouped].sort(([first], [second]) => second.localeCompare(first)).map(([month, rows]) => ({
    month,
    invoices: rows.sort((first, second) => (second.created_at || "").localeCompare(first.created_at || "")),
  }))
}
