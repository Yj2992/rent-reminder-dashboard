type UpiPlatform = "android" | "ios" | "desktop"

const apps = [
  { name: "Google Pay", androidPackage: "com.google.android.apps.nbu.paisa.user", iosPrefix: "gpay://upi/pay" },
  { name: "PhonePe", androidPackage: "com.phonepe.app", iosPrefix: "phonepe://pay" },
  { name: "Paytm", androidPackage: "net.one97.paytm", iosPrefix: "paytmmp://pay" },
] as const

export function upiPlatform(userAgent: string, platform: string, touchPoints: number): UpiPlatform {
  if (/Android/i.test(userAgent)) return "android"
  if (/iPhone|iPad|iPod/i.test(userAgent) || (platform === "MacIntel" && touchPoints > 1)) return "ios"
  return "desktop"
}

export function utilityUpiAppLinks(uri: string, platform: UpiPlatform, pageUrl: string) {
  const prefix = "upi://pay?"
  if (platform === "desktop" || !uri.startsWith(prefix)) return []
  const query = uri.slice(prefix.length)
  if (!query || /[#\s]/.test(query)) return []

  if (platform === "ios") {
    return apps.map(app => ({ name: app.name, href: app.iosPrefix + "?" + query }))
  }

  const fallback = new URL(pageUrl)
  fallback.hash = "scan-upi-qr"
  const encodedFallback = encodeURIComponent(fallback.toString())
  return apps.map(app => ({
    name: app.name,
    href: `intent://pay?${query}#Intent;scheme=upi;package=${app.androidPackage};S.browser_fallback_url=${encodedFallback};end`,
  }))
}
