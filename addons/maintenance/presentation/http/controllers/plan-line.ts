/** Bakım · Bakım planı kaydındaki satır tablosu: form okuma ve ekran değerleri (üreten: atlas make:entity). */
import { __, numberLocale } from '@atlas/kernel'
import { type HttpRequestContext } from '@atlas/sdk'
import { type PlanLineDto, type PlanLineInput } from '../../../contracts/index.ts'
import { str } from '../form-errors.ts'
import { outsideOptions } from '../outside.ts'

export interface LineValues {
  id: string
  variantId: string
  partName: string
  qty: string
}

const num = (v: string | null) => (v === null ? '' : Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 4 }))

/** Yeni satırın dolu gelen değerleri */
const blankLine = (): LineValues => ({
  id: '',
  variantId: '',
  partName: '',
  qty: '1',
})

/** Formdaki en büyük satır sırası; silinen satırların yeri boş kalır. */
const MAX_INDEX = 5000

/** Alan adları l<sıra>_<alan> biçimindedir. El değmemiş yeni satır kaydedilmez. */
export function readLines(ctx: HttpRequestContext): LineValues[] {
  const count = Math.min(Number(str(ctx.body.lineCount)) || 0, MAX_INDEX)
  const blank = blankLine()
  const untouched = (l: LineValues) =>
    !l.id && (Object.keys(blank) as Array<keyof LineValues>).every((k) => !l[k] || l[k] === blank[k])
  return Array.from({ length: count }, (_v, i) => {
    const at = (name: string) => ctx.body[`l${i}_${name}`]
    return {
      id: str(at('id')),
      variantId: str(at('variantId')),
      partName: str(at('partName')),
      qty: str(at('qty')),
    }
  }).filter((l) => !untouched(l))
}

/** Form satırlarını komut girdisine çevirir; asıl doğrulama komutun validate adımındadır. */
export const lineInputs = (lines: readonly LineValues[]) =>
  lines.map((l) => ({
    ...(l.id ? { id: l.id } : {}),
    variantId: l.variantId,
    partName: l.partName,
    ...(l.qty ? { qty: l.qty } : {}),
  })) as PlanLineInput[]

export const lineValues = (lines: readonly PlanLineDto[]): LineValues[] =>
  lines.map((l) => ({
    id: l.id,
    variantId: l.variantId,
    partName: l.partName,
    qty: l.qty,
  }))

/** Listede olmayan (pasif ya da okunamayan) kayıtlı ürün kaydederken silinmesin diye eklenir. */
async function productOptions(ctx: HttpRequestContext, lines: readonly LineValues[]) {
  const options = await outsideOptions(ctx, 'product')
  if (!options) return null
  const missing = lines.filter((l) => l.variantId && !options.some((o) => o.value === l.variantId))
  return [...options, ...missing.map((l) => ({ value: l.variantId, label: l.partName || __('Listede olmayan ürün') }))]
}

/** Satır tablosunun ekran verisi: düzenlenebilir belgede form satırları, değilse metin hücreleri. */
export async function lineScreen(
  ctx: HttpRequestContext,
  values: LineValues[],
  saved: readonly PlanLineDto[],
  editable: boolean
) {
  const blank = blankLine()
  // Boş belge bir satırla açılır; sonrakiler "Satır ekle" düğmesiyle gelir.
  const rows = values.length || !editable ? values : [blank]
  return {
    blank,
    rows: rows.map((l) => ({ ...l, amountText: '' })),
    cells: saved.map((l) => [l.partName, num(l.qty)]),
    /** Stok kurulu değilse null: parça yalnızca adıyla yazılır */
    options: { variantId: await productOptions(ctx, values) },
  }
}
