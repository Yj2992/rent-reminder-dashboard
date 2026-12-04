import type { ReactNode } from "react"
import { useEffect, useRef, useState } from "react"
import Head from "next/head"

export const tenantSections = {
  home: { label: "Overview", short: "Home", description: "Keep track of your balances, tenancy, and recent updates." },
  bills: { label: "Rent & payments", short: "Rent", description: "Review invoices by billing month, pay a balance, and find receipts." },
  utilities: { label: "Utilities", short: "Utilities", description: "Check your utility bills, your share, and any available receipts." },
  maintenance: { label: "Maintenance", short: "Repairs", description: "Report an issue and follow updates from your property manager." },
  documents: { label: "Documents", short: "Documents", description: "Find shared files and securely upload documents for this tenancy." },
  lease: { label: "Lease & deposit", short: "Lease", description: "Review your agreement, acknowledgements, and deposit ledger." },
  inspections: { label: "Handover media", short: "Handover", description: "Review move-in and move-out photos and videos by room." },
  updates: { label: "Updates", short: "Updates", description: "See document reminders and activity for this tenancy." },
  profile: { label: "Account", short: "Account", description: "Manage your profile, household members, and account security." },
}

export type TenantTab = keyof typeof tenantSections

const mainTabs: TenantTab[] = ["home", "bills", "utilities", "maintenance"]
const groups: { label: string; tabs: TenantTab[] }[] = [
  { label: "Main", tabs: mainTabs },
  { label: "Tenancy", tabs: ["documents", "lease", "inspections"] },
  { label: "Account", tabs: ["updates", "profile"] },
]

const paths: Record<TenantTab | "more" | "search" | "refresh", string> = {
  home: "M3 10l9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z",
  bills: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6m-6 4h6",
  utilities: "M13 2 4 14h7l-1 8 10-12h-7l1-8z",
  maintenance: "M14.4 6.5 17.5 3a5.5 5.5 0 0 0-7 7l-7 7a2.5 2.5 0 0 0 3.5 3.5l7-7a5.5 5.5 0 0 0 7-7l-3.5 3.1z",
  documents: "M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  lease: "M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7m-7 4h7",
  inspections: "M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0z",
  updates: "M6 9a6 6 0 0 1 12 0v5l2 3H4l2-3z m4 11h4",
  profile: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2",
  more: "M4 6h16M4 12h16M4 18h16",
  search: "M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0z m-1.5 4.5L21 21",
  refresh: "M20 11A8 8 0 1 0 18 17 M20 4v7h-7",
}

function WorkspaceIcon({ name, className = "h-5 w-5 shrink-0" }: { name: keyof typeof paths; className?: string }) {
  return <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}

export function TenantBrand() {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#1f6ad8] text-lg font-bold text-white">R</span>
      <div className="min-w-0">
        <p className="truncate text-base font-bold leading-tight text-white">Rentomatic</p>
        <p className="mt-0.5 truncate text-xs text-[#a5bbd7]">Tenant workspace</p>
      </div>
    </div>
  )
}

export default function TenantWorkspace({
  tab, navigate, tenantName, tenancy, tenancies, selectTenancy, refresh, busy, refreshing, children,
}: {
  tab: TenantTab
  navigate: (tab: TenantTab) => void
  tenantName: string
  tenancy: string
  tenancies: { key: string; label: string }[]
  selectTenancy: (key: string) => void
  refresh: () => void
  busy: boolean
  refreshing: boolean
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [mode, setMode] = useState<"search" | "menu">("search")
  const [query, setQuery] = useState("")
  const page = tenantSections[tab]

  useEffect(() => {
    function onShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        setMode("search")
        setQuery("")
        if (dialog.current && !dialog.current.open) dialog.current.showModal()
      }
    }
    window.addEventListener("keydown", onShortcut)
    return () => window.removeEventListener("keydown", onShortcut)
  }, [])
  useEffect(() => {
    if (mode === "search" && dialog.current?.open) search.current?.focus()
  }, [mode])

  function openMenu(next: "search" | "menu") {
    setMode(next)
    setQuery("")
    if (dialog.current && !dialog.current.open) dialog.current.showModal()
    if (next === "search") search.current?.focus()
  }

  function go(next: TenantTab) {
    dialog.current?.close()
    navigate(next)
  }

  const searchText = query.trim().toLowerCase()
  const searchGroups = groups.map((group) => ({
    ...group,
    tabs: group.tabs.filter((key) => `${tenantSections[key].label} ${tenantSections[key].description}`.toLowerCase().includes(searchText)),
  })).filter((group) => group.tabs.length > 0)

  function menu(dark = false) {
    const displayedGroups = dark || mode === "menu" ? groups : searchGroups
    return (
      <nav aria-label={dark ? "Tenant workspace" : "Workspace pages"} className="space-y-4">
        {displayedGroups.map((group) => (
          <div key={group.label}>
            <p className={`mb-2 px-3 text-xs font-semibold uppercase tracking-wider ${dark ? "text-[#9bb3d0]" : "text-[#60708d]"}`}>{group.label}</p>
            <ul className="space-y-0.5">
              {group.tabs.map((key) => (
                <li key={key}>
                  <button type="button" onClick={() => go(key)} aria-current={key === tab ? "page" : undefined}
                    className={`flex min-h-10 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-semibold transition ${key === tab
                      ? dark ? "bg-[#1f6ad8] text-white" : "bg-[#eff6ff] text-[#1756b5]"
                      : dark ? "text-[#dce6f2] hover:bg-[#20354b]" : "text-[#33415c] hover:bg-[#f4f7fb]"}`}>
                    <WorkspaceIcon name={key} />
                    {tenantSections[key].label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {!displayedGroups.length && <p className="px-3 py-5 text-sm text-[#60708d]">No pages match your search.</p>}
      </nav>
    )
  }

  return (
    <div className="min-h-screen bg-[var(--rm-bg)] text-[var(--rm-text)]">
      <Head><title>{page.label} · Rentomatic tenant portal</title></Head>
      <a href="#tenant-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-xl focus:bg-white focus:px-4 focus:py-2">Skip to content</a>
      <div className="mx-auto flex max-w-[1500px] gap-6 px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-3 sm:px-6 lg:py-5">
        <aside className="sticky top-5 hidden max-h-[calc(100dvh-2.5rem)] w-60 shrink-0 self-start overflow-auto rounded-2xl border border-[#1e2e4a] bg-[#0d1b2a] shadow-lg lg:block">
          <div className="border-b border-[#263749] p-5"><TenantBrand /></div>
          <div className="p-3">
            <button type="button" onClick={() => openMenu("search")} className="mb-5 flex min-h-11 w-full items-center gap-2 rounded-xl border border-[#35475d] px-3 text-left text-sm font-semibold text-[#dce6f2] hover:bg-[#20354b]">
              <WorkspaceIcon name="search" className="h-4 w-4 shrink-0" /> Quick jump
              <kbd className="ml-auto rounded-md bg-[#273b52] px-1.5 py-0.5 text-xs font-normal">Ctrl/⌘ K</kbd>
            </button>
            {menu(true)}
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <header className="sticky top-2 z-30 mb-4 flex items-center justify-between gap-2 rounded-2xl border border-[#1e2e4a] bg-[#0d1b2a] p-3 shadow-lg lg:hidden">
            <TenantBrand />
            <div className="flex shrink-0 gap-1 text-[#dce6f2]">
              <button type="button" aria-label="Quick jump" onClick={() => openMenu("search")} className="grid h-11 w-11 place-items-center rounded-xl hover:bg-[#20354b]"><WorkspaceIcon name="search" /></button>
              <button type="button" aria-label="Open workspace menu" onClick={() => openMenu("menu")} className="grid h-11 w-11 place-items-center rounded-xl hover:bg-[#20354b]"><WorkspaceIcon name="more" /></button>
            </div>
          </header>

          <main id="tenant-content" tabIndex={-1} className="min-w-0 scroll-mt-24 outline-none">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-4 border-b border-[#d6dfeb] pb-4">
              <div className="min-w-0">
                <h1 className="break-words text-2xl font-bold tracking-tight sm:text-[1.75rem]">{tab === "home" && tenantName ? `Welcome, ${tenantName}` : page.label}</h1>
                <p className="mt-1 text-sm leading-5 text-[#60708d]">{page.description}</p>
              </div>
              <div className="flex min-w-0 flex-wrap items-end gap-2">
                {tenancies.length > 1 ? (
                  <label className="min-w-0 text-xs font-semibold text-[#33415c]">
                    <span className="mb-1 block">Tenancy</span>
                    <select className="input max-w-[min(17rem,calc(100vw-3rem))]" value={tenancy} disabled={busy} onChange={(event) => selectTenancy(event.target.value)}>
                      {tenancies.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
                    </select>
                  </label>
                ) : tenancies[0] && <span className="max-w-full self-center break-words rounded-xl bg-[#e7eef8] px-3 py-2 text-sm font-semibold text-[#33415c]">{tenancies[0].label}</span>}
                <button type="button" onClick={refresh} disabled={refreshing || busy} className="btn-secondary min-h-11 gap-2 px-3">
                  <WorkspaceIcon name="refresh" className="h-4 w-4" /> {refreshing ? "Refreshing…" : "Refresh"}
                </button>
              </div>
            </div>
            {children}
          </main>
        </div>
      </div>

      <nav aria-label="Tenant shortcuts" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[#ccd5e4] bg-white/95 px-2 pb-[max(.5rem,env(safe-area-inset-bottom))] pt-2 shadow-lg backdrop-blur-xl lg:hidden">
        {mainTabs.map((key) => (
          <button key={key} type="button" onClick={() => navigate(key)} aria-current={key === tab ? "page" : undefined}
            className={`flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl p-1 text-[11px] font-semibold ${key === tab ? "bg-[#eff6ff] text-[#1756b5]" : "text-[#526683]"}`}>
            <WorkspaceIcon name={key} className="h-4 w-4" /> {tenantSections[key].short}
          </button>
        ))}
        <button type="button" aria-label="More workspace pages" onClick={() => openMenu("menu")}
          className={`flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl p-1 text-[11px] font-semibold ${mainTabs.includes(tab) ? "text-[#526683]" : "bg-[#eff6ff] text-[#1756b5]"}`}>
          <WorkspaceIcon name="more" className="h-4 w-4" /> More
        </button>
      </nav>

      <dialog ref={dialog} aria-labelledby="workspace-menu-title" className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-2xl border border-[#ccd5e4] bg-white p-4 text-[#182133] shadow-xl backdrop:bg-[#0d1b2a]/50">
        <div className="mb-3 flex items-center justify-between gap-3 px-2">
          <h2 id="workspace-menu-title" className="text-lg font-bold">{mode === "search" ? "Quick jump" : "Workspace menu"}</h2>
          <button type="button" onClick={() => dialog.current?.close()} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-[#60708d] hover:bg-[#f4f7fb]">Close</button>
        </div>
        {mode === "search" && (
          <form className="mb-4 px-2" onSubmit={(event) => {
            event.preventDefault()
            const match = searchGroups[0]?.tabs[0]
            if (match) go(match)
          }}>
            <input ref={search} aria-label="Search workspace pages" type="search" value={query} onChange={(event) => setQuery(event.target.value)} className="input" placeholder="Find a page…" />
          </form>
        )}
        {menu()}
      </dialog>
    </div>
  )
}
