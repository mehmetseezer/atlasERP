/**
 * Pure Domain GS1 Barcode & Identifier Validator (EAN-8, EAN-13, UPC-A, GTIN-14).
 */
export function validateGs1CheckDigit(rawCode: string): {
  valid: boolean
  reason?: string
} {
  const code = String(rawCode || '').trim()
  if (!/^\d+$/.test(code)) {
    return { valid: false, reason: 'GS1 barkod yalnızca rakamlardan oluşmalıdır.' }
  }

  if (![8, 12, 13, 14].includes(code.length)) {
    return {
      valid: false,
      reason:
        'GS1 barkod uzunluğu 8 (EAN-8), 12 (UPC-A), 13 (EAN-13) veya 14 (GTIN-14) hane olmalıdır.',
    }
  }

  const digits = code.split('').map(Number)
  const checkDigit = digits.pop()!
  let sum = 0

  // Weight from right-to-left (excluding check digit): alternating 3 and 1
  for (let i = digits.length - 1, pos = 0; i >= 0; i--, pos++) {
    sum += digits[i] * (pos % 2 === 0 ? 3 : 1)
  }

  const expected = (10 - (sum % 10)) % 10
  if (expected !== checkDigit) {
    return {
      valid: false,
      reason: `Geçersiz GS1 kontrol hanesi (beklenen son hane: ${expected}).`,
    }
  }

  return { valid: true }
}

export function validateProductBarcode(
  barcode: string,
  barcodeType: string
): { valid: boolean; reason?: string } {
  const clean = String(barcode || '').trim()
  if (clean.length < 4 || clean.length > 80) {
    return { valid: false, reason: 'Barkod uzunluğu 4 ile 80 karakter arasında olmalıdır.' }
  }

  const type = String(barcodeType || '').toUpperCase()
  if (type === 'EAN8' || type === 'EAN13' || type === 'UPCA' || type === 'GTIN14') {
    return validateGs1CheckDigit(clean)
  }

  return { valid: true }
}
