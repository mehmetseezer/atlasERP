/** Kalite · AQL tablosu kaydındaki satır tablosu: form okuma ve ekran değerleri (üreten: atlas make:entity). */
import { type HttpRequestContext } from '@atlas/sdk'
import { type AqlTableLineDto, type AqlTableLineInput } from '../../../contracts/index.ts'
import { str } from '../form-errors.ts'

export interface LineValues {
  id: string
  lotFrom: string
  lotTo: string
  sampleSize: string
  acceptNumber: string
}

/** Yeni satırın dolu gelen değerleri */
const blankLine = (): LineValues => ({
  id: '',
  lotFrom: '',
  lotTo: '',
  sampleSize: '',
  acceptNumber: '',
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
      lotFrom: str(at('lotFrom')),
      lotTo: str(at('lotTo')),
      sampleSize: str(at('sampleSize')),
      acceptNumber: str(at('acceptNumber')),
    }
  }).filter((l) => !untouched(l))
}

/** Form satırlarını komut girdisine çevirir; asıl doğrulama komutun validate adımındadır. */
export const lineInputs = (lines: readonly LineValues[]) =>
  lines.map((l) => ({
    ...(l.id ? { id: l.id } : {}),
    ...(l.lotFrom ? { lotFrom: Number(l.lotFrom) } : {}),
    ...(l.lotTo ? { lotTo: Number(l.lotTo) } : {}),
    ...(l.sampleSize ? { sampleSize: Number(l.sampleSize) } : {}),
    ...(l.acceptNumber ? { acceptNumber: Number(l.acceptNumber) } : {}),
  })) as AqlTableLineInput[]

export const lineValues = (lines: readonly AqlTableLineDto[]): LineValues[] =>
  lines.map((l) => ({
    id: l.id,
    lotFrom: String(l.lotFrom),
    lotTo: l.lotTo === null ? '' : String(l.lotTo),
    sampleSize: String(l.sampleSize),
    acceptNumber: String(l.acceptNumber),
  }))

/** Satır tablosunun ekran verisi: düzenlenebilir belgede form satırları, değilse metin hücreleri. */
export async function lineScreen(
  _ctx: HttpRequestContext,
  values: LineValues[],
  saved: readonly AqlTableLineDto[],
  editable: boolean
) {
  const blank = blankLine()
  // Boş belge bir satırla açılır; sonrakiler "Satır ekle" düğmesiyle gelir.
  const rows = values.length || !editable ? values : [blank]
  return {
    blank,
    rows: rows.map((l) => ({ ...l, amountText: '' })),
    cells: saved.map((l) => [String(l.lotFrom), l.lotTo === null ? '' : String(l.lotTo), String(l.sampleSize), String(l.acceptNumber)]),
    options: {},
  }
}
