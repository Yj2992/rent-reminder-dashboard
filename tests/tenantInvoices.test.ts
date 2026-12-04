import { describe, expect, it } from "vitest"
import { invoiceBillingMonth, summarizeTenantInvoice, tenantInvoiceGroups, tenantMoney, type TenantInvoice } from "../lib/tenantInvoices"

const sample = (fields: Partial<TenantInvoice> = {}): TenantInvoice => ({
  id: "invoice",
  status: "ISSUED",
  amount: 5_000_000,
  ...fields,
})

describe("tenant invoice history", () => {
  it("uses the billing month ahead of due and creation dates, with a legacy due-date fallback", () => {
    const july = sample({ id: "jul", billing_month: "2026-07-01", due_date: "2026-08-01", created_at: "2026-11-30T07:00:00Z" })
    const october = sample({ id: "oct", due_date: "1 Oct 2026" })
    expect(invoiceBillingMonth(july)).toBe("2026-07")
    expect(tenantInvoiceGroups([july, sample({ id: "unknown" }), october]).map(({ month }) => month)).toEqual(["2026-10", "2026-07", ""])
  })

  it("applies confirmed instalments, late fees and credits to the precise remaining balance", () => {
    const invoice = sample({ status: "PARTIALLY_PAID", paid_amount: 4_000_000, credited_amount: 5_050, late_fee_paise: 2_000 })
    expect(summarizeTenantInvoice(invoice)).toMatchObject({ label: "Partially paid", open: true, balance: 996_950 })
    expect(tenantMoney(996_950)).toBe("₹9,969.50")
  })

  it("shows review instead of prompting another payment after a proof is submitted", () => {
    expect(summarizeTenantInvoice(sample({ manual_payment_status: "SUBMITTED" }))).toMatchObject({
      review: true, label: "Proof under review", checkoutLabel: "View payment status",
    })
    expect(summarizeTenantInvoice(sample({ manual_payment_status: "DECLINED" }))).toMatchObject({
      review: true, label: "Proof needs attention", checkoutLabel: "View payment status",
    })
  })

  it("removes withdrawn and paid invoices from the open balance", () => {
    expect(summarizeTenantInvoice(sample({ status: "CANCELLED", manual_payment_status: "SUBMITTED" }))).toMatchObject({
      review: false, open: false, balance: 0, checkoutLabel: null,
    })
    expect(summarizeTenantInvoice(sample({ status: "PAID" }))).toMatchObject({
      open: false, balance: 0, checkoutLabel: "View receipt",
    })
  })
})
