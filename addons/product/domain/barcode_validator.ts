/**
 * GS1 Standard Barcode & GTIN Check-Digit Validator (EAN-8, EAN-13, UPC-A, GTIN-14, CODE128).
 */

export interface BarcodeValidationResult {
  valid: boolean
  normalized: string
  reason?: string
}

function computeGs1CheckDigit(digitsWithoutCheck: string): number {
  let sum = 0
  const len = digitsWithoutCheck.length
  for (let i = 0; i < len; i++) {
    const d = Number(digitsWithoutCheck[len - 1 - i])
    sum += i % 2 === 0 ? d * 3 : d
  }
  return (10 - (sum % 10)) % 10
}

export function validateGs1CheckDigit(code: string): BarcodeValidationResult {
  const normalized = code.trim()
  if (!/^\d+$/.test(normalized) || normalized.length < 8) {
    return { valid: false, normalized, reason: 'Geçersiz GS1 barkod formatı.' }
  }
  const expected = computeGs1CheckDigit(normalized.slice(0, -1))
  const valid = Number(normalized[normalized.length - 1]) === expected
  return {
    valid,
    normalized,
    reason: valid ? undefined : `GS1 kontrol hanesi geçersiz (beklenen: ${expected}).`,
  }
}

export function validateProductBarcode(
  rawBarcode: string,
  barcodeType: string = 'EAN13'
): BarcodeValidationResult {
  const normalized = rawBarcode.trim()
  if (!normalized) {
    return { valid: false, normalized, reason: 'Barkod boş olamaz.' }
  }

  const type = barcodeType.toUpperCase()
  const numericOnly = /^\d+$/.test(normalized)

  if (type === 'EAN13') {
    if (!numericOnly || normalized.length !== 13) {
      return { valid: false, normalized, reason: 'EAN-13 barkodu tam 13 rakamdan oluşmalıdır.' }
    }
    const expected = computeGs1CheckDigit(normalized.slice(0, 12))
    if (Number(normalized[12]) !== expected) {
      return {
        valid: false,
        normalized,
        reason: `EAN-13 kontrol hanesi geçersiz (beklenen son hane: ${expected}).`,
      }
    }
    return { valid: true, normalized }
  }

  if (type === 'EAN8') {
    if (!numericOnly || normalized.length !== 8) {
      return { valid: false, normalized, reason: 'EAN-8 barkodu tam 8 rakamdan oluşmalıdır.' }
    }
    const expected = computeGs1CheckDigit(normalized.slice(0, 7))
    if (Number(normalized[7]) !== expected) {
      return {
        valid: false,
        normalized,
        reason: `EAN-8 kontrol hanesi geçersiz (beklenen son hane: ${expected}).`,
      }
    }
    return { valid: true, normalized }
  }

  if (type === 'UPCA') {
    if (!numericOnly || normalized.length !== 12) {
      return { valid: false, normalized, reason: 'UPC-A barkodu tam 12 rakamdan oluşmalıdır.' }
    }
    const expected = computeGs1CheckDigit(normalized.slice(0, 11))
    if (Number(normalized[11]) !== expected) {
      return {
        valid: false,
        normalized,
        reason: `UPC-A kontrol hanesi geçersiz (beklenen son hane: ${expected}).`,
      }
    }
    return { valid: true, normalized }
  }

  if (type === 'GTIN14') {
    if (!numericOnly || normalized.length !== 14) {
      return { valid: false, normalized, reason: 'GTIN-14 barkodu tam 14 rakamdan oluşmalıdır.' }
    }
    const expected = computeGs1CheckDigit(normalized.slice(0, 13))
    if (Number(normalized[13]) !== expected) {
      return {
        valid: false,
        normalized,
        reason: `GTIN-14 kontrol hanesi geçersiz (beklenen son hane: ${expected}).`,
      }
    }
    return { valid: true, normalized }
  }

  if (normalized.length < 3) {
    return { valid: false, normalized, reason: 'Özel barkod en az 3 karakter olmalıdır.' }
  }
  return { valid: true, normalized }
}
