/**
 * TaxAndIbanValidator — Official TR VKN (10-digit), TCKN (11-digit) & ISO 13616 IBAN Mod-97 validator.
 */

export interface ValidationOutcome {
  valid: boolean
  formatted: string
  kind?: 'VKN' | 'TCKN' | 'FOREIGN' | 'IBAN'
  message?: string
}

export class TaxAndIbanValidator {
  /**
   * Validates Turkish VKN (10 digits) or TCKN (11 digits).
   * Non-TR alphanumeric tax numbers (e.g. EU VAT DE123456789) are accepted as FOREIGN.
   */
  static validateTaxId(raw: string | null | undefined, strictChecksum = true): ValidationOutcome {
    const cleaned = String(raw || '')
      .replace(/[\s\-]/g, '')
      .toUpperCase()
    if (!cleaned) {
      return { valid: true, formatted: '' }
    }

    if (!/^\d+$/.test(cleaned)) {
      if (/^[A-Z]{2}[A-Z0-9]{4,16}$/.test(cleaned)) {
        return { valid: true, formatted: cleaned, kind: 'FOREIGN' }
      }
      return {
        valid: false,
        formatted: cleaned,
        message: 'Vergi / TC Kimlik numarası geçerli formatta değil.',
      }
    }

    if (cleaned.length === 10) {
      if (!strictChecksum) return { valid: true, formatted: cleaned, kind: 'VKN' }
      const digits = cleaned.split('').map(Number)
      let sum = 0
      for (let i = 0; i < 9; i++) {
        const tmp = (digits[i] + (9 - i)) % 10
        const pow = (tmp * Math.pow(2, 9 - i)) % 9
        sum += tmp !== 0 && pow === 0 ? 9 : pow
      }
      const checkDigit = (10 - (sum % 10)) % 10
      const ok = checkDigit === digits[9]
      return {
        valid: ok,
        formatted: cleaned,
        kind: 'VKN',
        message: ok ? undefined : '10 haneli VKN kontrol basamağı hatalı.',
      }
    }

    if (cleaned.length === 11) {
      if (!strictChecksum) return { valid: true, formatted: cleaned, kind: 'TCKN' }
      const digits = cleaned.split('').map(Number)
      if (digits[0] === 0) {
        return { valid: false, formatted: cleaned, kind: 'TCKN', message: 'TCKN 0 ile başlayamaz.' }
      }
      const oddSum = digits[0] + digits[2] + digits[4] + digits[6] + digits[8]
      const evenSum = digits[1] + digits[3] + digits[5] + digits[7]
      const d10 = (((oddSum * 7 - evenSum) % 10) + 10) % 10
      const d11 = digits.slice(0, 10).reduce((a, b) => a + b, 0) % 10
      const ok = d10 === digits[9] && d11 === digits[10]
      return {
        valid: ok,
        formatted: cleaned,
        kind: 'TCKN',
        message: ok ? undefined : '11 haneli TCKN kontrol basamağı hatalı.',
      }
    }

    return {
      valid: false,
      formatted: cleaned,
      message: 'TR Vergi No 10 hane, TC Kimlik No 11 hane olmalıdır.',
    }
  }

  /**
   * Validates ISO 13616 IBAN using Mod-97 checksum and returns 4-char grouped format.
   */
  static validateIban(raw: string | null | undefined, strictChecksum = true): ValidationOutcome {
    const cleaned = String(raw || '')
      .replace(/\s+/g, '')
      .toUpperCase()
    if (!cleaned) {
      return { valid: false, formatted: '', kind: 'IBAN', message: 'IBAN boş bırakılamaz.' }
    }
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(cleaned)) {
      return {
        valid: false,
        formatted: cleaned,
        kind: 'IBAN',
        message: 'IBAN formatı geçersiz (örn. TR33 0006 1005 1978 6457 8413 26).',
      }
    }
    if (cleaned.startsWith('TR') && cleaned.length !== 26) {
      return {
        valid: false,
        formatted: cleaned,
        kind: 'IBAN',
        message: 'Türkiye IBAN numarası tam olarak 26 karakter olmalıdır.',
      }
    }

    const formatted = cleaned.replace(/(.{4})/g, '$1 ').trim()
    if (!strictChecksum) {
      return { valid: true, formatted, kind: 'IBAN' }
    }

    const rearranged = cleaned.slice(4) + cleaned.slice(0, 4)
    let remainder = 0
    for (let i = 0; i < rearranged.length; i++) {
      const code = rearranged.charCodeAt(i)
      const chunk = code >= 65 && code <= 90 ? String(code - 55) : rearranged[i]
      for (const element of chunk) {
        remainder = (remainder * 10 + Number(element)) % 97
      }
    }
    const ok = remainder === 1
    return {
      valid: ok,
      formatted,
      kind: 'IBAN',
      message: ok ? undefined : 'IBAN Mod-97 kontrol basamağı doğrulanamadı.',
    }
  }
}
