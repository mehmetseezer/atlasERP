/** Belge satırlarının tablo içinde düzenlenmesi: `qty_<id>`, `price_<id>`, `discount_<id>` alanları ve yeni satır. */
import { numberLocale } from '@atlas/kernel'
import type { SalesLineDto, SalesLineInput } from '../../contracts/index.ts'
import { flag, str } from './form-errors.ts'

type Body = Readonly<Record<string, unknown>>

/** "1250.5000" → "1250,50": giriş alanında binlik ayırıcı yazılmaz, ondalık ayırıcı kullanıcınındır. */
export function inputNumber(value: string, min = 0): string {
  const [int = '0', frac = ''] = value.split('.')
  const digits = frac.replace(/0+$/, '').padEnd(min, '0')
  const separator = (1.5).toLocaleString(numberLocale()).charAt(1)
  return digits ? `${int}${separator}${digits}` : int
}

/** Yazılan sayı: "1.250,50" gibi binlik ayırıcılı yazım da kabul edilir. */
const typed = (v: string) => {
  const t = v.trim()
  const [dot, comma] = [t.lastIndexOf('.'), t.lastIndexOf(',')]
  return dot < 0 || comma < 0 ? t : comma > dot ? t.replaceAll('.', '') : t.replaceAll(',', '')
}

/** "10+5" → zincir iskonto; boşsa alan gönderilmez ve geçerli anlaşma uygulanır. */
export function chainOf(text: string): Partial<Record<'discount1' | 'discount2' | 'discount3', string>> {
  const parts = text
    .replaceAll('%', '')
    .split('+')
    .map((x) => x.trim())
    .filter(Boolean)
  // Dördüncü iskonto sessizce atılmaz: üçüncü alan geçersiz sayılır ve hata gösterilir.
  const chain = parts.length > 3 ? [parts[0], parts[1], parts.slice(2).join('+')] : parts
  return Object.fromEntries(chain.map((d, i) => [`discount${i + 1}`, d]))
}

const same = (a: string, b: string) => a !== '' && Number(a.replace(',', '.')) === Number(b)

/** Gönderilen alanları kayıtlı satırlara işler. Alanı gelmeyen satır olduğu gibi kalır. */
export function editedLines(lines: readonly SalesLineDto[], body: Body, asInput: (l: SalesLineDto) => SalesLineInput) {
  const values: Record<string, string> = {}
  let changed = false
  const out = lines.map((l): SalesLineInput => {
    const field = (name: string) => {
      const key = `${name}_${l.id}`
      if (!(key in body)) return undefined
      return (values[key] = str(body[key]))
    }
    const base = asInput(l)
    const [description, qty, price, discount] = [field('description'), field('qty'), field('price'), field('discount')]
    if (l.type !== 'product') {
      if (description === undefined || description.trim() === l.description) return base
      changed = true
      return { ...base, description: description.trim() }
    }
    if (qty === undefined && price === undefined && discount === undefined) return base
    const newQty = qty === undefined ? l.qty : typed(qty)
    const newPrice = price === undefined ? l.unitPrice : typed(price)
    const shown = l.discounts.filter((d) => Number(d) > 0).map((d) => inputNumber(d)).join('+')
    const qtyChanged = !same(newQty, l.qty)
    const priceChanged = !same(newPrice, l.unitPrice)
    const discountChanged = discount !== undefined && discount.replaceAll(' ', '') !== shown
    if (!qtyChanged && !priceChanged && !discountChanged) return base
    changed = true
    const { unitPrice: _price, discount1: _d1, discount2: _d2, discount3: _d3, ...rest } = base
    // Fiyatına dokunulmamış satır liste fiyatındaysa yeniden aranır: miktar kademesi değişmiş olabilir.
    const keepPrice = priceChanged ? newPrice : l.listPrice !== null && same(l.unitPrice, l.listPrice) ? '' : l.unitPrice
    return {
      ...rest,
      qty: newQty,
      ...(keepPrice ? { unitPrice: keepPrice } : {}),
      ...(discountChanged ? chainOf(discount) : { ...('discount1' in base ? { discount1: base.discount1!, discount2: base.discount2!, discount3: base.discount3! } : {}) }),
    }
  })
  return { lines: out, changed, values }
}

const NEW_FIELDS = ['variantId', 'description', 'qty', 'uomCode', 'unitPrice', 'discount1', 'discount2', 'discount3'] as const

/** Yeni satır alanları; hiçbiri doldurulmamışsa null */
export function newLine(body: Body): { input: SalesLineInput; values: Record<string, string> } | null {
  const values: Record<string, string> = {
    type: str(body.type) || 'product',
    discount: str(body.discount),
    isOptional: flag(body.isOptional) ? 'true' : '',
    ...Object.fromEntries(NEW_FIELDS.map((key) => [key, str(body[key])])),
  }
  if (![...NEW_FIELDS, 'discount'].some((key) => values[key]) && !('type' in body && !('customerId' in body))) return null
  const input: Record<string, unknown> = { type: values.type }
  for (const key of NEW_FIELDS) if (values[key]) input[key] = key === 'qty' || key === 'unitPrice' ? typed(values[key]) : values[key]
  Object.assign(input, chainOf(values.discount ?? ''))
  if (values.isOptional) input.isOptional = true
  return { input: input as unknown as SalesLineInput, values }
}
