/** Sipariş satırlarının tablo içinde düzenlenmesi: `qty_<id>`, `price_<id>`, `discount_<id>` alanları ve yeni satır. */
import { numberLocale } from '@atlas/kernel'
import type { PurchaseOrderLineDto, PurchaseOrderLineInput } from '../../contracts/index.ts'
import { str } from './form-errors.ts'

type Body = Readonly<Record<string, unknown>>

/** "1250.5000" → "1250,50": giriş alanında binlik ayırıcı yazılmaz, ondalık ayırıcı kullanıcınındır. */
export function inputNumber(value: string, min = 0): string {
  const [int = '0', frac = ''] = value.split('.')
  const digits = frac.replace(/0+$/, '').padEnd(min, '0')
  const separator = (1.5).toLocaleString(numberLocale()).charAt(1)
  return digits ? `${int}${separator}${digits}` : int
}

/** Yazılan sayı: "1.250,50" gibi binlik ayırıcılı yazım da kabul edilir. */
export const typed = (v: string) => {
  const t = v.replaceAll('%', '').trim()
  const [dot, comma] = [t.lastIndexOf('.'), t.lastIndexOf(',')]
  return dot < 0 || comma < 0 ? t : comma > dot ? t.replaceAll('.', '') : t.replaceAll(',', '')
}

const same = (a: string, b: string) => a !== '' && Number(a.replace(',', '.')) === Number(b)

/** Kayıtlı satırı komut girdisine çevirir (satır listesi her işlemde bütün gönderilir). */
export const asInput = (l: PurchaseOrderLineDto): PurchaseOrderLineInput => ({
  variantId: l.variantId,
  description: l.description,
  qty: l.qtyOrdered,
  uomCode: l.uomCode,
  // Elle girilmemiş fiyat gönderilmez: miktar kademesi değişmiş olabilir, komut yeniden bulur.
  ...(l.priceSource === 'manual' ? { unitPrice: l.unitPrice } : {}),
  discount: l.discount,
  ...(l.withholdingCode ? { withholdingCode: l.withholdingCode } : {}),
  ...(l.expectedDate ? { expectedDate: l.expectedDate } : {}),
  ...(l.requisitionLineId ? { requisitionLineId: l.requisitionLineId } : {}),
})

/** Gönderilen alanları kayıtlı satırlara işler. Alanı gelmeyen satır olduğu gibi kalır. */
export function editedLines(lines: readonly PurchaseOrderLineDto[], body: Body) {
  const values: Record<string, string> = {}
  let changed = false
  const out = lines.map((l): PurchaseOrderLineInput => {
    const field = (name: string, current: string) => {
      const key = `${name}_${l.id}`
      if (!(key in body)) return undefined
      const value = typed((values[key] = str(body[key])))
      return same(value, current) ? undefined : value
    }
    const [qty, price, discount] = [field('qty', l.qtyOrdered), field('price', l.unitPrice), field('discount', l.discount)]
    // Boş bırakılmış iskonto sıfırdır.
    const newDiscount = discount === '' ? (Number(l.discount) ? '0' : undefined) : discount
    if (qty === undefined && price === undefined && newDiscount === undefined) return asInput(l)
    changed = true
    const { unitPrice, ...rest } = asInput(l)
    const keep = price ?? unitPrice
    return { ...rest, ...(qty === undefined ? {} : { qty }), ...(keep ? { unitPrice: keep } : {}), ...(newDiscount === undefined ? {} : { discount: newDiscount }) }
  })
  return { lines: out, changed, values }
}

const NEW_FIELDS = ['variantId', 'description', 'qty', 'uomCode', 'unitPrice', 'discount', 'withholdingCode', 'lineExpectedDate'] as const

/** Yeni satır alanları; hiçbiri doldurulmamışsa null. Siparişin kendi `expectedDate` alanıyla karışmasın diye gün ayrı adla gelir. */
export function newLine(body: Body): { input: PurchaseOrderLineInput; values: Record<string, string> } | null {
  const values: Record<string, string> = Object.fromEntries(NEW_FIELDS.map((key) => [key, str(body[key]).trim()]))
  if (!NEW_FIELDS.some((key) => values[key])) return null
  const input: Record<string, string> = {}
  for (const key of NEW_FIELDS) if (values[key]) input[key === 'lineExpectedDate' ? 'expectedDate' : key] = key === 'qty' || key === 'unitPrice' || key === 'discount' ? typed(values[key]) : values[key]
  return { input: input as unknown as PurchaseOrderLineInput, values }
}
