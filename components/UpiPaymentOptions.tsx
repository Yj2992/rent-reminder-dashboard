import { useEffect, useState } from "react"
import { upiPlatform, utilityUpiAppLinks } from "../lib/utilityUpiApps"
import styles from "./PaymentCheckout.module.css"

export function UpiPaymentOptions({ uri, qr, upiId }: { uri: string; qr: string; upiId: string }) {
  const [device, setDevice] = useState<{ platform: ReturnType<typeof upiPlatform>; pageUrl: string } | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [copyResult, setCopyResult] = useState<{ id: string; copied: boolean } | null>(null)
  useEffect(() => {
    setDevice({
      platform: upiPlatform(navigator.userAgent, navigator.platform, navigator.maxTouchPoints),
      pageUrl: window.location.href,
    })
  }, [])
  const options = device ? utilityUpiAppLinks(uri, device.platform, device.pageUrl) : null
  const links = options?.apps || []
  const copyStatus = copyResult?.id === upiId ? copyResult.copied : null

  async function copyUpiId() {
    try {
      await navigator.clipboard.writeText(upiId)
      setCopyResult({ id: upiId, copied: true })
    } catch {
      setCopyResult({ id: upiId, copied: false })
    }
  }

  return <div className={styles.upi}>
    <div>
      <h1 className={styles.heading}>Pay with UPI</h1>
      <p className={styles.description}>Check the amount and UPI ID in your app before paying.</p>
    </div>
    {links.length > 0 && <div className="space-y-2">
      <button type="button" className={styles.primaryButton} aria-expanded={choosing} aria-controls="upi-app-options" onClick={() => setChoosing(open => !open)}>
        Choose UPI app
      </button>
      <div id="upi-app-options" hidden={!choosing} className="space-y-2">
        <ul aria-label="UPI app shortcuts" className={styles.appList}>
          {links.map(app => <li key={app.name}>
            <a href={app.href} className={styles.appLink}>{app.name}</a>
          </li>)}
        </ul>
        {options?.otherAppHref && (
          <a href={options.otherAppHref} className={styles.secondaryButton}>Pay with another UPI app</a>
        )}
        <p className={styles.appHelp}>
          Choose an app you’ve installed. If it doesn’t open, use the QR code in your preferred UPI app.
        </p>
      </div>
    </div>}
    <div id="scan-upi-qr" tabIndex={-1} className={styles.qrCard}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qr} alt="Scan this QR in a UPI app" width={320} height={320} className={styles.qrImage} />
      <div className="min-w-0">
        <h2 className={styles.qrTitle}>Scan the QR code</h2>
        {links.length > 0 && <p className={styles.qrNote}>
          Scan from another device, or save the QR and open it in BHIM’s Scan &amp; Pay.
        </p>}
        <dl className={styles.upiId}>
          <dt>UPI ID</dt>
          <dd>{upiId}</dd>
        </dl>
        <div className={styles.qrActions}>
          <button type="button" className={styles.textAction} onClick={copyUpiId}>
            {copyStatus === true ? "Copied" : "Copy UPI ID"}
          </button>
          {links.length > 0 && <a href={qr} download="rentomatic-upi-qr.png" className={styles.textAction}>Save QR</a>}
          <span role="status" className={copyStatus === false ? styles.appHelp : "sr-only"}>
            {copyStatus === true ? "UPI ID copied." : copyStatus === false ? "Select the UPI ID to copy it." : null}
          </span>
        </div>
      </div>
    </div>
  </div>
}
