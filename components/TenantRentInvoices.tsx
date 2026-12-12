import Link from "next/link"
import { useState } from "react"
import {
  billingMonthLabel,
  formatTenantDate,
  invoiceBillingMonth,
  summarizeTenantInvoice,
  tenantInvoiceGroups,
  tenantMoney,
  type TenantInvoice,
} from "../lib/tenantInvoices"

const pillTone = {
  green: "bg-[#e2f5ed] text-[#096352]",
  rose: "bg-[#fee4e1] text-[#9b2a1a]",
  amber: "bg-[#fff3db] text-[#7a4d09]",
  blue: "bg-[#e6efff] text-[#1756b5]",
  neutral: "bg-[#eef2f7] text-[#475770]",
}

export function TenantInvoiceRow({ invoice, compact = false }: { invoice: TenantInvoice; compact?: boolean }) {
  const { label, tone, open, total, balance, checkoutLabel } = summarizeTenantInvoice(invoice)
  const facts = [
    { label: "Invoice total", amount: total },
    { label: "Payments applied", amount: invoice.paid_amount || 0 },
    { label: "Credits applied", amount: invoice.credited_amount || 0 },
    { label: "Refunds recorded", amount: invoice.refunded_amount || 0 },
    { label: "Late fee included", amount: invoice.late_fee_paise || 0 },
  ].filter((fact, index) => index === 0 || fact.amount > 0)

  return (
    <article className={`min-w-0 rounded-2xl border border-[#d7e0ec] bg-white ${compact ? "p-3.5" : "p-4 shadow-[var(--rm-shadow)] sm:p-5"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words text-sm font-bold sm:text-base">{invoice.invoice_number || "Invoice"}</h3>
            {invoice.source_type === "MAINTENANCE_RESPONSIBILITY" && <span className="text-xs font-semibold text-[#526683]">Maintenance</span>}
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${pillTone[tone]}`}>{label}</span>
          </div>
          <p className="mt-1 text-xs text-[#60708d]">
            {invoice.due_date ? `Due ${formatTenantDate(invoice.due_date)}` : "Due date unavailable"}
            {invoice.grace_period_days > 0 && !compact ? ` · ${invoice.grace_period_days}-day grace period` : ""}
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-[#60708d]">{open ? "Balance" : "Invoice total"}</p>
          <p className="text-lg font-bold tabular-nums">{tenantMoney(open ? balance : total)}</p>
        </div>
      </div>
      {!compact && (open || facts.length > 1) && (
        <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-3 rounded-xl bg-[#f4f7fb] px-4 py-3">
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt className="text-xs text-[#60708d]">{fact.label}</dt>
              <dd className="mt-0.5 text-sm font-semibold tabular-nums">{tenantMoney(fact.amount)}</dd>
            </div>
          ))}
        </dl>
      )}
      {checkoutLabel && invoice.payment_token ? (
        <div className="mt-3 flex justify-end">
          <Link href={`/pay/${encodeURIComponent(invoice.payment_token)}`} prefetch={false} className={open && checkoutLabel === "Open checkout" ? "btn-primary" : "btn-secondary"}>{checkoutLabel}</Link>
        </div>
      ) : open && <p className="mt-3 text-xs text-[#60708d]">Contact your property manager for a payment link.</p>}
    </article>
  )
}

type Filter = "all" | "due" | "review" | "partial" | "paid"

export default function TenantRentInvoices({ invoices }: { invoices: TenantInvoice[] }) {
  const [search, setSearch] = useState("")
  const [month, setMonth] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>("all")
  const allGroups = tenantInvoiceGroups(invoices)
  const searchText = search.trim().toLowerCase()
  const candidates = invoices.map((invoice) => ({ invoice, summary: summarizeTenantInvoice(invoice) })).filter(({ invoice, summary }) => {
    const invoiceMonth = invoiceBillingMonth(invoice)
    if (month !== null && month !== invoiceMonth) return false
    return [invoice.invoice_number, formatTenantDate(invoice.due_date), invoice.due_date, billingMonthLabel(invoiceMonth), summary.label]
      .some((item) => item?.toLowerCase().includes(searchText))
  })
  const filters: { key: Filter; label: string; matches: typeof candidates }[] = [
    { key: "all", label: "All", matches: candidates },
    { key: "due", label: "To pay", matches: candidates.filter(({ summary }) => summary.open && !summary.review) },
    { key: "review", label: "Under review", matches: candidates.filter(({ summary }) => summary.review) },
    { key: "partial", label: "Partially paid", matches: candidates.filter(({ summary }) => summary.partial) },
    { key: "paid", label: "Paid", matches: candidates.filter(({ summary }) => summary.paid) },
  ]
  const matches = filters.find((option) => option.key === filter)?.matches || []
  const groups = tenantInvoiceGroups(matches.map(({ invoice }) => invoice))
  const isFiltered = filter !== "all" || month !== null || !!search

  function reset() {
    setSearch("")
    setMonth(null)
    setFilter("all")
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-[#d7e0ec] bg-white p-4 shadow-[var(--rm-shadow)] sm:p-5">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <label className="text-sm font-semibold text-[#33415c]">
            Find an invoice
            <input className="input mt-1.5" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Invoice number, month, date, or status" />
          </label>
          <label className="text-sm font-semibold text-[#33415c]">
            Billing month
            <select className="input mt-1.5" value={month ?? "all"} onChange={(event) => setMonth(event.target.value === "all" ? null : event.target.value)}>
              <option value="all">All months</option>
              {allGroups.map((group) => <option key={group.month} value={group.month}>{billingMonthLabel(group.month)}</option>)}
            </select>
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#e6edf6] pt-4" role="group" aria-label="Invoice status">
          {filters.map((option) => (
            <button type="button" key={option.key} aria-pressed={filter === option.key} onClick={() => setFilter(option.key)}
              className={`min-h-10 rounded-full border px-3.5 text-sm font-semibold ${filter === option.key ? "border-[#1f6ad8] bg-[#1f6ad8] text-white" : "border-[#d7e0ec] text-[#33415c] hover:bg-[#f4f7fb]"}`}>
              {option.label} ({option.matches.length})
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-[#60708d]">
          <p role="status">Showing {matches.length} of {invoices.length} invoices</p>
          {isFiltered && <button type="button" onClick={reset} className="min-h-9 rounded-md px-2 font-semibold text-[#1756b5] hover:bg-[#eff6ff]">Reset filters</button>}
        </div>
      </div>

      {groups.map((group) => (
        <section key={group.month} aria-label={billingMonthLabel(group.month)} className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 px-1">
            <h2 className="text-lg font-bold tracking-tight">{billingMonthLabel(group.month)}</h2>
            <span className="rounded-full bg-[#e7eef8] px-2.5 py-1 text-xs font-semibold text-[#526683]">{group.invoices.length} {group.invoices.length === 1 ? "invoice" : "invoices"}</span>
          </div>
          {group.invoices.map((invoice) => <TenantInvoiceRow key={invoice.id} invoice={invoice} />)}
        </section>
      ))}
      {!groups.length && <p className="rounded-2xl border border-dashed border-[#ccd5e4] bg-white p-6 text-center text-sm text-[#60708d]">{invoices.length ? "No invoices match your filters." : "Your invoices will appear here when your property manager issues them."}</p>}
    </div>
  )
}
