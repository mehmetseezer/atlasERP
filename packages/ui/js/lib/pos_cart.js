/**
 * Kasa sepetinin hesabı. Sunucudaki fiş hesabıyla (addons/pos/domain/pricing.ts) kuruşu kuruşuna aynıdır; bağlantı
 * kesikken tahsil edilen tutar sonradan değişemez. Tutarlar kuruş, miktarlar binde bir, oranlar yüzde bir cinsinden
 * tam sayıdır (BigInt); kayan noktalı sayı yoktur.
 */

/** "1.250,5" ya da "1250.5" → { ok, text: "1250.50" }; `digits` ondalık basamak sınırıdır. */
export function parseDecimal(value, digits) {
  let s = String(value ?? '').trim().replace(/\s/g, '')
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  if (!new RegExp(`^\\d{1,9}(\\.\\d{0,${digits}})?$`).test(s)) return null
  const [whole, fraction = ''] = s.split('.')
  return `${BigInt(whole)}.${fraction.padEnd(digits, '0')}`
}

const scaled = (text, digits) => {
  const [whole, fraction = ''] = String(text || '0').split('.')
  return BigInt(whole + fraction.padEnd(digits, '0').slice(0, digits))
}
export const kurus = (text) => scaled(text, 2)
export const lira = (value) => {
  const sign = value < 0n ? '-' : ''
  const s = String(value < 0n ? -value : value).padStart(3, '0')
  return `${sign}${s.slice(0, -2)}.${s.slice(-2)}`
}
/** Yarım yukarı yuvarlanan bölme (pozitif sayılar) */
const divide = (n, d) => (2n * n + d) / (2n * d)

/** Satırın iskonto öncesi, iskonto ve ödenecek tutarı (KDV dahil, kuruş) */
export function lineAmounts({ qty, unitPrice, discountRate }) {
  const raw = scaled(qty, 3) * kurus(unitPrice)
  const gross = divide(raw, 1000n)
  const total = divide(raw * (10000n - scaled(discountRate || '0', 2)), 10000000n)
  return { gross, discount: gross - total, total }
}
export const cartTotal = (lines) => lines.reduce((sum, l) => sum + lineAmounts(l).total, 0n)

/** "3*869..." yazımında çarpan ve kod */
export function readScan(text) {
  const match = /^(\d{1,6}(?:[.,]\d{1,3})?)\s*[*xX]\s*(.+)$/.exec(text.trim())
  return match ? { qty: parseDecimal(match[1], 3), code: match[2].trim() } : { qty: null, code: text.trim() }
}

export function multiplyQty(a, b) {
  return qtyText(divide(scaled(a, 3) * scaled(b, 3), 1000n))
}
export function addQty(a, b) {
  return qtyText(scaled(a, 3) + scaled(b, 3))
}
const qtyText = (value) => {
  const s = String(value).padStart(4, '0')
  return `${s.slice(0, -3)}.${s.slice(-3)}`
}

const fold = (s) => s.toLocaleLowerCase('tr')
/** Barkod ve ürün kodu tam, ad ve kod parça parça aranır. */
export function buildIndex(items) {
  const codes = new Map()
  for (const item of items) {
    codes.set(fold(item.code), { item, uomCode: item.saleUomCode, qty: '1' })
    item.search = fold(`${item.code} ${item.name}`)
  }
  // Barkod, aynı yazılan ürün kodundan önce gelir.
  for (const item of items) for (const b of item.barcodes) codes.set(fold(b.barcode), { item, uomCode: b.uomCode, qty: b.qty, barcode: b.barcode })
  return codes
}
export const findCode = (codes, code) => codes.get(fold(code))
export function searchItems(items, { text, category }, limit) {
  const words = fold(text).split(/\s+/).filter(Boolean)
  const found = []
  for (const item of items) {
    if (category && item.category !== category) continue
    if (!words.every((w) => item.search.includes(w))) continue
    found.push(item)
    if (found.length === limit) break
  }
  return found
}
