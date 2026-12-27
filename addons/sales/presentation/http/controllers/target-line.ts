/** Satış ve pazarlama · Satış hedefi kaydındaki satır tablosu: form okuma ve ekran değerleri (üreten: atlas make:entity). */
import { numberLocale } from '@atlas/kernel'
import { type HttpRequestContext } from '@atlas/sdk'
import { type TargetLineDto, type TargetLineInput } from '../../../contracts/index.ts'
import { str } from '../form-errors.ts'

export interface LineValues {
  id: string
  month: string
  revenue: string
}

const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 })

/** Yeni satırın dolu gelen değerleri */
const blankLine = (): LineValues => ({
  id: '',
  month: '',
  revenue: '',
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
      month: str(at('month')),
      revenue: str(at('revenue')),
    }
  }).filter((l) => !untouched(l))
}

/** Form satırlarını komut girdisine çevirir; asıl doğrulama komutun validate adımındadır. */
export const lineInputs = (lines: readonly LineValues[]) =>
  lines.map((l) => ({
    ...(l.id ? { id: l.id } : {}),
    ...(l.month ? { month: Number(l.month) } : {}),
    ...(l.revenue ? { revenue: l.revenue } : {}),
  })) as TargetLineInput[]

export const lineValues = (lines: readonly TargetLineDto[]): LineValues[] =>
  lines.map((l) => ({
    id: l.id,
    month: String(l.month),
    revenue: l.revenue,
  }))

/** Satır tablosunun ekran verisi: düzenlenebilir belgede form satırları, değilse metin hücreleri. */
export async function lineScreen(
  _ctx: HttpRequestContext,
  values: LineValues[],
  saved: readonly TargetLineDto[],
  editable: boolean
) {
  const blank = blankLine()
  // Boş belge bir satırla açılır; sonrakiler "Satır ekle" düğmesiyle gelir.
  const rows = values.length || !editable ? values : [blank]
  return {
    blank,
    rows: rows.map((l) => ({ ...l, amountText: '' })),
    cells: saved.map((l) => [String(l.month), money(l.revenue)]),
    options: {},
  }
}
