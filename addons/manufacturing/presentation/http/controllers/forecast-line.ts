/** Üretim · Satış tahmini kaydındaki satır tablosu: form okuma ve ekran değerleri (üreten: atlas make:entity). */
import { numberLocale } from '@atlas/kernel'
import { type HttpRequestContext } from '@atlas/sdk'
import { type ForecastLineDto, type ForecastLineInput } from '../../../contracts/index.ts'
import { str } from '../form-errors.ts'

export interface LineValues {
  id: string
  period: string
  qty: string
}

const num = (v: string | null) => (v === null ? '' : Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 4 }))

/** Yeni satırın dolu gelen değerleri */
const blankLine = (): LineValues => ({
  id: '',
  period: '',
  qty: '',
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
      period: str(at('period')),
      qty: str(at('qty')),
    }
  }).filter((l) => !untouched(l))
}

/** Form satırlarını komut girdisine çevirir; asıl doğrulama komutun validate adımındadır. */
export const lineInputs = (lines: readonly LineValues[]) =>
  lines.map((l) => ({
    ...(l.id ? { id: l.id } : {}),
    period: l.period,
    ...(l.qty ? { qty: l.qty } : {}),
  })) as ForecastLineInput[]

export const lineValues = (lines: readonly ForecastLineDto[]): LineValues[] =>
  lines.map((l) => ({
    id: l.id,
    period: l.period,
    qty: l.qty,
  }))

/** Satır tablosunun ekran verisi: düzenlenebilir belgede form satırları, değilse metin hücreleri. */
export async function lineScreen(
  _ctx: HttpRequestContext,
  values: LineValues[],
  saved: readonly ForecastLineDto[],
  editable: boolean
) {
  const blank = blankLine()
  // Boş belge bir satırla açılır; sonrakiler "Satır ekle" düğmesiyle gelir.
  const rows = values.length || !editable ? values : [blank]
  return {
    blank,
    rows: rows.map((l) => ({ ...l, amountText: '' })),
    cells: saved.map((l) => [l.period, num(l.qty)]),
    options: {},
  }
}
