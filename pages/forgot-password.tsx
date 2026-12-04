import Link from "next/link"
import { useState, type FormEvent } from "react"
import TenantAuthCard from "../components/TenantAuthCard"
import { tenantAuth } from "../lib/tenantAuth"

export default function ForgotPassword() {
  const [email, setEmail] = useState("")
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function requestReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!tenantAuth || busy) return
    setError("")
    setBusy(true)
    try {
      const { error: requestError } = await tenantAuth.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: new URL("/reset-password", window.location.origin).href,
      })
      if (requestError) throw requestError
      setSent(true)
    } catch {
      setError("A reset email couldn’t be requested. Try again in a moment.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <TenantAuthCard title={sent ? "Check your email" : "Forgot your password?"}>
      {sent ? (
        <div className="mt-4 space-y-3 text-sm text-[#60708d]">
          <p role="status">If an account exists for <strong className="break-all">{email.trim()}</strong>, we’ll send you a password reset link. Check your inbox and spam folder.</p>
          <button type="button" onClick={() => setSent(false)} className="font-semibold text-[#1756b5] hover:underline">Request another link</button>
        </div>
      ) : (
        <form onSubmit={requestReset} className="mt-4 space-y-4">
          <p className="text-sm text-[#60708d]">Enter the email address registered with your property manager.</p>
          <label className="block text-sm font-semibold">Email address
            <input className="input mt-1.5" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </label>
          {(error || !tenantAuth) && <p role="alert" className="text-sm text-[#9b2a1a]">{error || "Password recovery is temporarily unavailable."}</p>}
          <button type="submit" className="btn-primary w-full" disabled={busy || !tenantAuth}>{busy ? "Sending…" : "Send reset link"}</button>
        </form>
      )}
      <Link href="/login" className="mt-4 inline-block rounded-lg py-2 text-sm font-semibold text-[#1756b5] hover:underline">Back to sign in</Link>
    </TenantAuthCard>
  )
}
