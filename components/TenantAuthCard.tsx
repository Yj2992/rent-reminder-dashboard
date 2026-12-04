import Head from "next/head"
import type { ReactNode } from "react"
import { TenantBrand } from "./TenantWorkspace"

export default function TenantAuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center bg-[#f4f7fb] px-4 py-8 text-[#182133]">
      <Head><title>{title} · Rentomatic tenant portal</title></Head>
      <section className="w-full max-w-md overflow-hidden rounded-2xl border border-[#ccd5e4] bg-white shadow-[var(--rm-shadow)]">
        <div className="bg-[#0d1b2a] px-5 py-4 sm:px-7"><TenantBrand /></div>
        <div className="p-5 sm:p-7">
          <h1 className="mb-2 text-2xl font-bold leading-tight tracking-tight">{title}</h1>
          {children}
        </div>
      </section>
    </main>
  )
}
