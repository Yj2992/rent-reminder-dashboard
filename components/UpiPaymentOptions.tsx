import { useEffect, useState } from "react"
import { upiPlatform, utilityUpiAppLinks } from "../lib/utilityUpiApps"

export function UpiPaymentOptions({ uri, qr, upiId }: { uri: string; qr: string; upiId: string }) {
  const [device, setDevice] = useState<{ platform: ReturnType<typeof upiPlatform>; pageUrl: string } | null>(null)
  const [choosing, setChoosing] = useState(false)
  useEffect(() => {
    setDevice({
      platform: upiPlatform(navigator.userAgent, navigator.platform, navigator.maxTouchPoints),
      pageUrl: window.location.href,
    })
  }, [])
  const links = device ? utilityUpiAppLinks(uri, device.platform, device.pageUrl) : []

  return <>
    <div>
      <h1 className="text-[25px] font-bold tracking-tight">Pay with UPI</h1>
      <p className="mt-1 text-sm leading-relaxed text-slate-600">
        {links.length ? "Choose your UPI app on this device or use the QR code." : "Scan the QR code with your UPI app."}
      </p>
    </div>
    {links.length > 0 && <div className="space-y-3">
      <button type="button" className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#1c55cf] px-4 py-3 text-sm font-semibold text-white! transition hover:bg-[#1748b1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" aria-expanded={choosing} aria-controls="upi-app-options" onClick={() => setChoosing(open => !open)}>
        Choose UPI app
      </button>
      <div id="upi-app-options" hidden={!choosing} className="space-y-3 rounded-xl border border-slate-200 p-3">
        <ul className="grid grid-cols-3 gap-2">
          {links.map(app => <li key={app.name}>
            <a href={app.href} className="flex min-h-11 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 px-2 py-2 text-center text-sm font-semibold text-blue-900! hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{app.name}</a>
          </li>)}
        </ul>
        {device?.platform === "android" && <p className="text-xs text-slate-600">
          <a href={uri} className="font-semibold text-blue-800! underline! underline-offset-2">Use your phone’s default UPI app</a>
        </p>}
        <p className="text-xs leading-relaxed text-slate-600">If the app doesn’t open, try Chrome or Safari, or use the QR code below.</p>
      </div>
    </div>}
    <div id="scan-upi-qr" className="flex scroll-mt-4 flex-col items-center gap-4 rounded-2xl border border-slate-200 bg-[#f6f8fd] p-4">
      <div className="rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qr} alt="Scan this QR in a UPI app" width={320} height={320} className="size-44 sm:size-48" />
      </div>
      <dl className="text-center text-sm">
        <dt className="text-slate-600">Check the amount and UPI ID in your app before paying.</dt>
        <dd className="mt-1 break-all font-semibold text-slate-950">{upiId}</dd>
      </dl>
      {links.length > 0 && <a href={qr} download="rentomatic-upi-qr.png" className="text-xs font-semibold text-blue-800! underline! underline-offset-2">Save QR to scan from your app</a>}
    </div>
  </>
}

