/**
 * 💰 Atlas ERP Finansal Hesaplama & Para Birimi Yardımcıları
 *
 * IEEE-754 Kayan noktalı (floating-point) sayı hatalarını engeller.
 * Örnek: (0.1 + 0.2 !== 0.3) veya (19.999999999999996) gibi tutarsızlıkları çözer.
 */

/**
 * 🔢 İstenen ondalık basamağa (varsayılan 2) göre güvenli finansal yuvarlama yapar.
 */
export function roundMoney(amount: unknown, decimals: number = 2): number {
  if (amount === null || amount === undefined) return 0
  const num = typeof amount === 'number' ? amount : Number(amount)
  if (Number.isNaN(num) || !Number.isFinite(num)) return 0

  const factor = Math.pow(10, decimals)
  return Math.round((num + Number.EPSILON) * factor) / factor
}

/**
 * 🧾 KDV ve Matrah Hesaplaması
 */
export function calcVat(
  untaxedAmount: number,
  vatRatePercent: number = 20
): { untaxed: number; vat: number; total: number } {
  const cleanUntaxed = roundMoney(untaxedAmount, 2)
  const vat = roundMoney((cleanUntaxed * vatRatePercent) / 100, 2)
  const total = roundMoney(cleanUntaxed + vat, 2)

  return {
    untaxed: cleanUntaxed,
    vat,
    total,
  }
}

/**
 * 💵 Para Tutarı Formatlama (Örn: ₺12.450,75 veya 12.450,75 EUR)
 * Sembol veya para kodu doğrudan parametre olarak aktarılır (Hardcoded sözlük içermez)
 */
export function formatMoney(
  amount: unknown,
  currencySymbolOrCode: string = '₺',
  locale: string = 'tr-TR'
): string {
  const num = roundMoney(amount)
  const formatted = num.toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

  if (!currencySymbolOrCode) return formatted

  // Tek karakterlik semboller (₺, $, €, £, ¥) başa, uzun kodlar (EUR, USD, CHF) sona eklenir
  if (currencySymbolOrCode.length === 1) {
    return `${currencySymbolOrCode}${formatted}`
  }

  return `${formatted} ${currencySymbolOrCode}`
}
