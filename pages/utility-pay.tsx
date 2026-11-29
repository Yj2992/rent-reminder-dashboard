import Head from "next/head"
import { useRouter } from "next/router"
import { useEffect, useState, type FormEvent } from "react"
import axios from "axios"
import { OWNER_BACKEND_BASE_URL } from "../lib/sharedRules"

const api = process.env.NEXT_PUBLIC_BACKEND_BASE_URL || OWNER_BACKEND_BASE_URL
type PaymentDetails =
  | { status: "READY"; amount: string; upiId: string; upiUri: string; qr: string }
  | { status: "PENDING" | "APPROVED" | "DECLINED" }

export default function UtilityPay() {
  const router = useRouter()
  const token = typeof router.query.token === "string" ? router.query.token : ""
  const [details, setDetails] = useState<PaymentDetails | null>(null)
  const [utr, setUtr] = useState("")
  const [proof, setProof] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    if (!router.isReady) return
    const controller = new AbortController()
    setDetails(null)
    setError("")
    if (!token) {
      setError("Open the utility payment link from Rentomatic.")
      return
    }
    axios.post<PaymentDetails>(api + "/utility/upi/details", { token }, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setDetails(data) })
      .catch(e => {
        if (!controller.signal.aborted) setError(e.response?.data?.message || "Unable to open this utility payment link.")
      })
    return () => controller.abort()
  }, [router.isReady, token, refresh])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !token || details?.status !== "READY") return
    setError("")
    if (proof && proof.size > 2_000_000) {
      setError("Choose a screenshot under 2 MB.")
      return
    }
    setBusy(true)
    try {
      const form = new FormData()
      form.append("token", token)
      form.append("utr", utr.trim())
      if (proof) form.append("proof", proof)
      await axios.post(api + "/utility/upi/proof", form)
      setDetails({ status: "PENDING" })
      setUtr("")
      setProof(null)
    } catch (e) {
      setError(axios.isAxiosError(e) ? e.response?.data?.message || "Unable to submit proof." : "Unable to submit proof.")
    } finally {
      setBusy(false)
    }
  }

  return <>
    <Head><title>Utility payment · Rentomatic</title><meta name="robots" content="noindex" /><meta name="referrer" content="no-referrer" /></Head>
    <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900">
      <section className="mx-auto max-w-lg space-y-5 rounded-3xl border border-slate-200 bg-white p-6">
        <h1 className="text-2xl font-semibold">Pay utility bill</h1>
        {!details && !error && <p role="status">Checking payment link…</p>}
        {details?.status === "READY" && <>
          <p className="text-3xl font-semibold">₹{details.amount}</p>
          <p>Scan the QR or open your UPI app. Check that it shows Rentomatic’s UPI ID <strong>{details.upiId}</strong> and the exact amount above.</p>
          {/* The backend generates this PNG from the same UPI URI used by the link. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={details.qr} alt="Scan to pay Rentomatic through UPI" width={320} height={320} className="mx-auto h-auto max-w-full" />
          <a href={details.upiUri} className="inline-block font-semibold text-blue-700 underline">Open UPI app</a>
          <form onSubmit={submit} className="space-y-3 border-t pt-4">
            <h2 className="font-semibold">Already paid? Submit proof</h2>
            <label className="block">UPI reference / UTR<input required minLength={6} maxLength={35} pattern="[A-Za-z0-9]+" value={utr} onChange={e => setUtr(e.target.value)} className="mt-1 block w-full rounded-lg border p-2" /></label>
            <label className="block">Screenshot (optional)<input type="file" accept="image/png,image/jpeg" className="mt-1 block max-w-full" onChange={e => setProof(e.target.files?.[0] ?? null)} /></label>
            <button disabled={busy} type="submit" className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? "Submitting…" : "Submit for review"}</button>
          </form>
        </>}
        {details?.status === "PENDING" && <p role="status">Proof received. Rentomatic will confirm your collection after checking the bank credit.</p>}
        {details?.status === "APPROVED" && <p role="status">Your payment to Rentomatic is confirmed. Check Utilities for the biller settlement status.</p>}
        {details?.status === "DECLINED" && <p role="status">Rentomatic could not verify this proof. Contact support before paying again.</p>}
        {error && <p role="alert" className="text-red-800">{error}</p>}
        {(error || details?.status === "PENDING") && <button type="button" onClick={() => setRefresh(n => n + 1)} className="text-blue-700 underline">Check latest status</button>}
        <p><a className="text-blue-700 underline" href="mailto:support@rentomatic.in">Contact Rentomatic support</a></p>
      </section>
    </main>
  </>
}
