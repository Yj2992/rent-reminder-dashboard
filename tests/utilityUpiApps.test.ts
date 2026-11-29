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

  it("uses explicit iOS schemes while preserving the payment parameters", () => {
    expect(utilityUpiAppLinks(uri, "ios", checkout)).toEqual([
      { name: "Google Pay", href: "gpay://upi/pay?" + query },
      { name: "PhonePe", href: "phonepe://pay?" + query },
      { name: "Paytm", href: "paytmmp://pay?" + query },
    ])
  })

  it("targets the selected Android package and falls back to the checkout QR", () => {
    const packages = ["com.google.android.apps.nbu.paisa.user", "com.phonepe.app", "net.one97.paytm"]
    const links = utilityUpiAppLinks(uri, "android", checkout)
    expect(links.map(link => link.href)).toEqual(packages.map(packageName =>
      "intent://pay?" + query + "#Intent;scheme=upi;package=" + packageName +
      ";S.browser_fallback_url=" + encodeURIComponent(checkout + "#scan-upi-qr") + ";end"
    ))
  })

  it("leaves desktop on the QR and rejects non-payment URLs or extra intent fragments", () => {
    expect(utilityUpiAppLinks(uri, "desktop", checkout)).toEqual([])
    for (const input of ["https://example.com/pay", "upi://pay?", uri + "#Intent;package=elsewhere;end"]) {
      expect(utilityUpiAppLinks(input, "android", checkout)).toEqual([])
    }
  })
})
