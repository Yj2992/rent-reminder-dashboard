import Link from "next/link"
import { useEffect, useState, type FormEvent } from "react"
import TenantAuthCard from "../components/TenantAuthCard"
import { tenantAuth } from "../lib/tenantAuth"

let recoveryUserId: string | null = null

// Register before hydration in case Supabase consumes the URL while React is mounting.
if (typeof window !== "undefined" && window.location.pathname === "/reset-password") {
  tenantAuth?.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") recoveryUserId = session?.user.id || null
    if (event === "SIGNED_OUT" || (session && session.user.id !== recoveryUserId)) recoveryUserId = null
  })
}

export default function ResetPassword() {
  const [userId, setUserId] = useState<string | null>(null)
  const [checking, setChecking] = useState(true)
  const [password, setPassword] = useState("")
  const [confirmation, setConfirmation] = useState("")
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState("")
  const [signedOut, setSignedOut] = useState(false)

  useEffect(() => {
    if (!tenantAuth) {
      setChecking(false)
      return
    }
    const { data: { subscription } } = tenantAuth.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || (event === "INITIAL_SESSION" && session?.user.id === recoveryUserId)) {
        setUserId(session?.user.id || null)
      } else if (event === "SIGNED_OUT" || (session && session.user.id !== recoveryUserId)) {
        setUserId(null)
      }
      if (event === "INITIAL_SESSION" || event === "PASSWORD_RECOVERY") setChecking(false)
    })
    return () => subscription.unsubscribe()
  }, [])

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!tenantAuth || !userId || userId !== recoveryUserId || busy) return
    if (password !== confirmation) {
      setError("The passwords must match.")
      return
    }
    setBusy(true)
    setError("")
    try {
      const { data, error: checkError } = await tenantAuth.auth.getUser()
      if (checkError || data.user?.id !== recoveryUserId || data.user?.id !== userId) {
        setUserId(null)
        return
      }
      const { error: updateError } = await tenantAuth.auth.updateUser({ password })
      if (updateError) throw updateError
      recoveryUserId = null
      setPassword("")
      setConfirmation("")
      setDone(true)
      try {
        const signedOutResult = await tenantAuth.auth.signOut({ scope: "local" })
        setSignedOut(!signedOutResult.error)
      } catch {
        // The password is already saved even if this device cannot sign out.
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t update your password. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <TenantAuthCard title={done ? "Password updated" : "Set a new password"}>
      {done ? (
        <div role="status" className="mt-4 space-y-4">
          <p className="text-sm text-[#60708d]">Your new password is saved.</p>
          <Link href={signedOut ? "/login" : "/tenant"} className="btn-primary">{signedOut ? "Sign in" : "Go to your workspace"}</Link>
        </div>
      ) : checking ? <p role="status" className="mt-4 text-sm text-[#60708d]">Checking your reset link…</p> : userId ? (
        <form onSubmit={savePassword} className="mt-4 space-y-4">
          <p className="text-sm text-[#60708d]">Use at least 8 characters.</p>
          <label className="block text-sm font-semibold">New password
            <input className="input mt-1.5" type="password" autoComplete="new-password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} required />
          </label>
          <label className="block text-sm font-semibold">Confirm new password
            <input className="input mt-1.5" type="password" autoComplete="new-password" minLength={8} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required />
          </label>
          {error && <p role="alert" className="text-sm text-[#9b2a1a]">{error}</p>}
          <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? "Saving…" : "Update password"}</button>
        </form>
      ) : (
        <div className="mt-4 space-y-4">
          <p role="alert" className="text-sm text-[#9b2a1a]">{tenantAuth ? "This reset link is invalid or has expired." : "Password recovery is temporarily unavailable."}</p>
          <Link href="/forgot-password" className="btn-secondary">Request a new reset link</Link>
        </div>
      )}
    </TenantAuthCard>
  )
}
