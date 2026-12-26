/**
 * Gelen e-Fatura satırının alış faturası satırına çevrilmesi. Saf TypeScript: I/O yok, float yok.
 *
 * Alış faturası net tutarı miktar × fiyat × iskonto yüzdesinden hesaplar; belgede ise tutarlar yazılıdır. Aynı net
 * tutarı veren fiyat ve iskonto aranır; bulunamazsa fiyat net tutardan bölünür.
 */
const SCALE = 8
const ONE = 10n ** BigInt(SCALE)

export function scaled(text: string): bigint {
  const negative = text.startsWith('-')
  const [whole = '0', fraction = ''] = text.replace('-', '').split('.')
  const value = BigInt(`${whole || '0'}${fraction.slice(0, SCALE).padEnd(SCALE, '0')}`)
  return negative ? -value : value
}
/** Yarım yukarı yuvarlayarak `digits` ondalıklı metin */
export function rounded(value: bigint, digits: number): string {
  const step = 10n ** BigInt(SCALE - digits)
  const abs = value < 0n ? -value : value
  const text = ((abs + step / 2n) / step).toString().padStart(digits + 1, '0')
  const body = digits ? `${text.slice(0, -digits)}.${text.slice(-digits)}` : text
  return value < 0n && /[1-9]/.test(text) ? `-${body}` : body
}
const times = (a: bigint, b: bigint) => (a * b) / ONE

export interface PricedLine {
  readonly qty: string
  readonly unitPrice: string
  /** Yüzde; iskonto yoksa boş */
  readonly discount: string
}

/** Miktar en çok 3, fiyat en çok 4, iskonto yüzdesi en çok 2 ondalıklıdır. */
export function priceLine(l: { qty: string; unitPrice: string; net: string }): PricedLine {
  const qtyText = rounded(scaled(l.qty), 3)
  const qty = scaled(qtyText)
  const net = scaled(l.net)
  const netText = rounded(net, 2)
  const price = rounded(scaled(l.unitPrice), 4)
  const gross = times(qty, scaled(price))
  if (rounded(gross, 2) === netText) return { qty: qtyText, unitPrice: price, discount: '' }
  if (gross > net && net >= 0n) {
    const discount = rounded(((gross - net) * 100n * ONE) / gross, 2)
    if (rounded(gross - times(gross, scaled(discount) / 100n), 2) === netText) return { qty: qtyText, unitPrice: price, discount }
  }
  return { qty: qtyText, unitPrice: qty === 0n ? price : rounded((net * ONE) / qty, 4), discount: '' }
}

/** "20", "20.0" yüzdesi ile 1/5 oranı aynı mı */
export const samePercent = (percent: string, rate: { numerator: number; denominator: number }) =>
  scaled(percent) * BigInt(rate.denominator) === 100n * ONE * BigInt(rate.numerator)

/** Tedarikçinin ürününü tanıtan anahtar: kodu varsa kodu, yoksa adı */
export const itemKey = (l: { sellerCode: string; name: string }) =>
  l.sellerCode.trim() ? `k:${l.sellerCode.trim()}` : `a:${l.name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR').slice(0, 200)}`
