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
  if (amount == null) return 0
  const num = typeof amount === 'number' ? amount : Number(amount)
  if (isNaN(num) || !isFinite(num)) return 0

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
 * 💵 Para Birimi Formatlama (Örn: ₺12.450,75)
 */
export function formatMoney(
  amount: unknown,
  currency: string = 'TRY',
  locale: string = 'tr-TR'
): string {
  const num = roundMoney(amount)
  const formatted = num.toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

  if (currency === 'TRY' || currency === 'TL') {
    return `₺${formatted}`
  }
  if (currency === 'USD') {
    return `$${formatted}`
  }
  if (currency === 'EUR') {
    return `€${formatted}`
  }

  return `${formatted} ${currency}`
}
