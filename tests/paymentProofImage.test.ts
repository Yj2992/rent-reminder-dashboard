import { afterEach, describe, expect, it, vi } from "vitest"
import { preparePaymentProofImage } from "../lib/paymentProofImage"

afterEach(() => vi.unstubAllGlobals())

function stubImageEncoder(result: (maxEdge: number) => Blob) {
  const close = vi.fn()
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 4000, height: 3000, close }))
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ fillRect: vi.fn(), drawImage: vi.fn() }),
    toBlob: (callback: BlobCallback) => callback(result(Math.max(canvas.width, canvas.height))),
  }
  vi.stubGlobal("document", { createElement: () => canvas })
  return close
}

describe("payment proof images", () => {
  it("keeps a valid PNG at the upload limit unchanged", async () => {
    const png = new File([new Uint8Array(2_000_000)], "proof.png", { type: "image/png" })
    await expect(preparePaymentProofImage(png)).resolves.toBe(png)
  })

  it("reduces a large cheque photo until it fits the upload limit", async () => {
    const close = stubImageEncoder(edge => new Blob(
      [new Uint8Array(edge > 2048 ? 2_000_001 : 1_500_000)],
      { type: "image/jpeg" },
    ))
    const original = new File([new Uint8Array(4_000_000)], "cheque.png", { type: "image/png" })
    const proof = await preparePaymentProofImage(original)
    expect(proof).toMatchObject({ name: "cheque-compressed.jpg", type: "image/jpeg", size: 1_500_000 })
    expect(close).toHaveBeenCalledOnce()
  })

  it("rejects an image when re-encoding cannot produce a file within the limit", async () => {
    const close = stubImageEncoder(() => new Blob([new Uint8Array(2_000_001)], { type: "image/jpeg" }))
    const original = new File(["image"], "cheque.webp", { type: "image/webp" })
    await expect(preparePaymentProofImage(original)).rejects.toThrow("upload limit")
    expect(close).toHaveBeenCalledOnce()
  })
})
