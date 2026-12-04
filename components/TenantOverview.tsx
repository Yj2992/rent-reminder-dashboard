import type { ReactNode } from "react"
import type { TenantTab } from "./TenantWorkspace"
import { TenantInvoiceRow } from "./TenantRentInvoices"
import { formatTenantDate, tenantMoney, type TenantInvoice } from "../lib/tenantInvoices"

export type TenantUpdate = { id: string; title: string; message: string; createdAt?: string }

export function TenantUpdates({ updates }: { updates: TenantUpdate[] }) {
  if (!updates.length) return <p className="rounded-xl bg-[#f4f7fb] p-4 text-sm text-[#60708d]">No updates for this tenancy yet.</p>
  return (
    <ul className="divide-y divide-[#e6edf6]">
      {updates.map((update) => (
        <li key={update.id} className="py-3 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h3 className="text-sm font-bold">{update.title}</h3>
            {update.createdAt && <time dateTime={update.createdAt} className="text-xs text-[#60708d]">{formatTenantDate(update.createdAt)}</time>}
          </div>
          <p className="mt-1 break-words text-sm leading-5 text-[#60708d]">{update.message}</p>
        </li>
      ))}
    </ul>
  )
}

function OverviewPanel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl border border-[#d7e0ec] bg-white p-4 shadow-[var(--rm-shadow)] sm:p-5">
      <div className="mb-4 flex min-h-10 flex-wrap items-center justify-between gap-2 border-b border-[#e6edf6] pb-3">
        <h2 className="font-bold tracking-tight sm:text-lg">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

const overviewActionClass = "inline-flex min-h-9 shrink-0 items-center rounded-lg px-2 text-sm font-semibold text-[#1756b5] hover:bg-[#eff6ff]"

export default function TenantOverview({ invoices, rentBalance, utilities, openRequests, securityDeposit, documents, updates, navigate }: {
  invoices: TenantInvoice[]
  rentBalance: number
  utilities: { id: string; name: string; dueDate?: string; share: number }[]
  openRequests: number
  securityDeposit: number | null
  documents: number
  updates: TenantUpdate[]
  navigate: (tab: TenantTab) => void
}) {
  const utilitiesDue = utilities.reduce((sum, bill) => sum + bill.share, 0)
  const stats: { label: string; value: string; detail: string; tab: TenantTab }[] = [
    { label: "Rent balance", value: tenantMoney(rentBalance), detail: `${invoices.length} open ${invoices.length === 1 ? "invoice" : "invoices"}`, tab: "bills" },
    { label: "Utilities ready to pay", value: tenantMoney(utilitiesDue), detail: `${utilities.length} ${utilities.length === 1 ? "bill" : "bills"} · your share`, tab: "utilities" },
    { label: "Maintenance", value: String(openRequests), detail: openRequests === 1 ? "Active request" : "Active requests", tab: "maintenance" },
    { label: "Security deposit", value: securityDeposit === null ? "Not recorded" : tenantMoney(securityDeposit), detail: "View deposit ledger", tab: "lease" },
  ]
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {stats.map((stat) => (
          <button type="button" key={stat.tab} onClick={() => navigate(stat.tab)} className="min-w-0 rounded-2xl border border-[#d7e0ec] bg-white p-3.5 text-left shadow-[var(--rm-shadow)] transition hover:border-[#93b5e8] hover:bg-[#fbfdff] sm:p-4">
            <span className="block text-sm font-semibold leading-tight text-[#526683]">{stat.label}</span>
            <span className="mt-2 block break-words text-lg font-bold tracking-tight tabular-nums sm:text-2xl">{stat.value}</span>
            <span className="mt-1 block text-xs leading-tight text-[#60708d]">{stat.detail}</span>
          </button>
        ))}
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <OverviewPanel title="Open rent invoices" action={<button type="button" className={overviewActionClass} onClick={() => navigate("bills")}>All invoices</button>}>
          {invoices.length ? (
            <div className="space-y-3">
              {invoices.slice(0, 3).map((invoice) => <TenantInvoiceRow key={invoice.id} invoice={invoice} compact />)}
              {invoices.length > 3 && <p className="text-sm text-[#60708d]">{invoices.length - 3} more in Rent &amp; payments</p>}
            </div>
          ) : <p className="rounded-xl bg-[#f4f7fb] p-4 text-sm text-[#60708d]">There are no open rent invoices.</p>}
        </OverviewPanel>
        <OverviewPanel title="Utility bills" action={<button type="button" className={overviewActionClass} onClick={() => navigate("utilities")}>View utilities</button>}>
          {utilities.length ? (
            <ul className="space-y-3">
              {utilities.slice(0, 3).map((bill) => (
                <li key={bill.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d7e0ec] p-3.5">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-bold">{bill.name}</p>
                    {bill.dueDate && <p className="mt-1 text-xs text-[#60708d]">Due {formatTenantDate(bill.dueDate)}</p>}
                  </div>
                  <div className="shrink-0">
                    <p className="text-xs text-[#60708d]">Your share due</p>
                    <p className="text-sm font-bold tabular-nums">{tenantMoney(bill.share)}</p>
                  </div>
                </li>
              ))}
              {utilities.length > 3 && <li className="text-sm text-[#60708d]">{utilities.length - 3} more in Utilities</li>}
            </ul>
          ) : <p className="rounded-xl bg-[#f4f7fb] p-4 text-sm text-[#60708d]">You have no utility balances ready for payment.</p>}
        </OverviewPanel>
        <OverviewPanel title="Recent updates" action={<button type="button" className={overviewActionClass} onClick={() => navigate("updates")}>All updates</button>}>
          <TenantUpdates updates={updates.slice(0, 4)} />
        </OverviewPanel>
        <OverviewPanel title="Tenancy shortcuts">
          <div className="divide-y divide-[#e6edf6]">
            {([
              { label: "Documents", detail: `${documents} ${documents === 1 ? "file" : "files"} in your vault`, tab: "documents" },
              { label: "Maintenance", detail: "Report an issue or follow a request", tab: "maintenance" },
              { label: "Handover media", detail: "Review move-in and move-out condition", tab: "inspections" },
            ] satisfies { label: string; detail: string; tab: TenantTab }[]).map((shortcut) => (
              <button type="button" onClick={() => navigate(shortcut.tab)} key={shortcut.tab} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left hover:bg-[#f4f7fb]">
                <span><span className="block text-sm font-semibold">{shortcut.label}</span><span className="block text-xs text-[#60708d]">{shortcut.detail}</span></span>
                <span aria-hidden="true" className="text-[#1756b5]">→</span>
              </button>
            ))}
          </div>
        </OverviewPanel>
      </div>
    </div>
  )
}
