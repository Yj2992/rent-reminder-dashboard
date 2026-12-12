import { compressImageFile } from "./mediaCompressor"

const MAX_PROOF_BYTES = 2_000_000

export async function preparePaymentProofImage(file: File): Promise<File> {
  if (
    file.size > 0 &&
    file.size <= MAX_PROOF_BYTES &&
    (file.type === "image/png" || file.type === "image/jpeg")
  ) {
    return file
  }

  return compressImageFile(file, MAX_PROOF_BYTES)
}
