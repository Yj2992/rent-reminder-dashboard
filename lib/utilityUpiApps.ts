type UpiPlatform = "android" | "ios" | "desktop"

type UpiApp =
  | { name: string; androidPackage: string; iosPrefix?: string }
  | { name: string; scanQr: true }

const qrAnchor = "#scan-upi-qr"
const apps: UpiApp[] = [
  { name: "Google Pay", androidPackage: "com.google.android.apps.nbu.paisa.user", iosPrefix: "gpay://upi/pay" },
  { name: "PhonePe", androidPackage: "com.phonepe.app", iosPrefix: "phonepe://pay" },
  { name: "Paytm", androidPackage: "net.one97.paytm", iosPrefix: "paytmmp://pay" },
  { name: "BHIM · Scan QR", scanQr: true },
  { name: "CRED", androidPackage: "com.dreamplug.androidapp", iosPrefix: "credpay://upi/pay" },
  { name: "Amazon Pay", androidPackage: "in.amazon.mShop.android.shopping", iosPrefix: "amazonpay://upi/pay" },
  { name: "Navi", androidPackage: "com.naviapp", iosPrefix: "navi://pay" },
  { name: "super.money", androidPackage: "money.super.payments" },
  { name: "MobiKwik", androidPackage: "com.mobikwik_new" },
  { name: "PayZapp", androidPackage: "com.hdfcbank.payzapp" },
  { name: "ICICI iMobile", androidPackage: "com.csam.icici.bank.imobile" },
  { name: "BHIM SBI Pay", androidPackage: "com.sbi.upi" },
  { name: "Freecharge", androidPackage: "com.freecharge.android" },
  { name: "WhatsApp Pay", androidPackage: "com.whatsapp" },
]

export function upiPlatform(userAgent: string, platform: string, touchPoints: number): UpiPlatform {
  if (/Android/i.test(userAgent)) return "android"
  if (/iPhone|iPad|iPod/i.test(userAgent) || (platform === "MacIntel" && touchPoints > 1)) return "ios"
  return "desktop"
}

export function utilityUpiAppLinks(uri: string, platform: UpiPlatform, pageUrl: string) {
  const prefix = "upi://pay?"
  if (platform === "desktop" || !uri.startsWith(prefix)) return { apps: [], otherAppHref: null }
  const query = uri.slice(prefix.length)
  if (!query || /[#\s]/.test(query)) return { apps: [], otherAppHref: null }

  if (platform === "ios") {
    return {
      apps: apps.flatMap(app => {
        if ("scanQr" in app) return [{ name: app.name, href: qrAnchor }]
        if (app.iosPrefix) return [{ name: app.name, href: app.iosPrefix + "?" + query }]
        return []
      }),
      otherAppHref: null,
    }
  }

  const fallback = new URL(pageUrl)
  fallback.hash = qrAnchor
  const encodedFallback = encodeURIComponent(fallback.toString())
  function androidIntent(packageName?: string) {
    const target = packageName ? `package=${packageName};` : ""
    return `intent://pay?${query}#Intent;scheme=upi;${target}S.browser_fallback_url=${encodedFallback};end`
  }

  return {
    apps: apps.map(app => ({
      name: app.name,
      href: "scanQr" in app ? qrAnchor : androidIntent(app.androidPackage),
    })),
    otherAppHref: androidIntent(),
  }
}
