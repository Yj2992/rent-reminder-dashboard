import { describe, expect, it } from "vitest"
import { upiPlatform, utilityUpiAppLinks } from "../lib/utilityUpiApps"

const query = "pa=demo%40upi&pn=Rentomatic&am=50.01&cu=INR&tr=order123"
const uri = "upi://pay?" + query
const checkout = "https://rentomatic.in/utility-pay?token=demo"

describe("utility UPI app links", () => {
  it("recognizes phones and iPad desktop-mode browsers", () => {
    expect(upiPlatform("Mozilla/5.0 (Linux; Android 15)", "Linux armv8l", 5)).toBe("android")
    expect(upiPlatform("Mozilla/5.0 (iPhone)", "iPhone", 5)).toBe("ios")
    expect(upiPlatform("Mozilla/5.0 (Macintosh)", "MacIntel", 5)).toBe("ios")
    expect(upiPlatform("Mozilla/5.0 (Macintosh)", "MacIntel", 0)).toBe("desktop")
  })

  it("uses explicit iOS schemes and routes BHIM to the QR", () => {
    const options = utilityUpiAppLinks(uri, "ios", checkout)
    expect(options.otherAppHref).toBeNull()
    expect(options.apps).toEqual([
      { name: "Google Pay", href: "gpay://upi/pay?" + query },
      { name: "PhonePe", href: "phonepe://pay?" + query },
      { name: "Paytm", href: "paytmmp://pay?" + query },
      { name: "BHIM · Scan QR", href: "#scan-upi-qr" },
      { name: "CRED", href: "credpay://upi/pay?" + query },
      { name: "Amazon Pay", href: "amazonpay://upi/pay?" + query },
      { name: "Navi", href: "navi://pay?" + query },
    ])
  })

  it("targets Android packages and routes BHIM to the QR", () => {
    const packages = [
      "com.google.android.apps.nbu.paisa.user", "com.phonepe.app", "net.one97.paytm",
      "com.dreamplug.androidapp", "in.amazon.mShop.android.shopping", "com.naviapp",
      "money.super.payments", "com.mobikwik_new", "com.hdfcbank.payzapp", "com.csam.icici.bank.imobile",
      "com.sbi.upi", "com.freecharge.android", "com.whatsapp",
    ]
    const options = utilityUpiAppLinks(uri, "android", checkout)
    const fallback = ";S.browser_fallback_url=" + encodeURIComponent(checkout + "#scan-upi-qr") + ";end"
    const intent = "intent://pay?" + query + "#Intent;scheme=upi"
    expect(options.apps.filter(link => link.href === "#scan-upi-qr")).toEqual([
      { name: "BHIM · Scan QR", href: "#scan-upi-qr" },
    ])
    expect(options.apps.filter(link => link.href !== "#scan-upi-qr").map(link => link.href)).toEqual(packages.map(packageName =>
      intent + ";package=" + packageName + fallback
    ))
    expect(options.otherAppHref).toBe(intent + fallback)
  })

  it("leaves desktop on the QR and rejects non-payment URLs or extra intent fragments", () => {
    expect(utilityUpiAppLinks(uri, "desktop", checkout)).toEqual({ apps: [], otherAppHref: null })
    for (const input of ["https://example.com/pay", "upi://pay?", uri + "#Intent;package=elsewhere;end"]) {
      expect(utilityUpiAppLinks(input, "android", checkout)).toEqual({ apps: [], otherAppHref: null })
    }
  })
})
