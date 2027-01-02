/** Nakliye · Sefer kaydındaki satır tablosu: form okuma ve ekran değerleri (üreten: atlas make:entity). */
import { numberLocale } from '@atlas/kernel'
import { type HttpRequestContext } from '@atlas/sdk'
import { TripLineKindOptions, TripLinePaidByOptions, type TripLineDto, type TripLineInput } from '../../../contracts/index.ts'
import { str } from '../form-errors.ts'

export interface LineValues {
  id: string
  kind: string
  description: string
  amount: string
  paidBy: string
}

const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 })
interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''

/** Yeni satırın dolu gelen değerleri */
const blankLine = (): LineValues => ({
  id: '',
  kind: 'fuel',
  description: '',
  amount: '',
  paidBy: 'company',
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
      kind: str(at('kind')),
      description: str(at('description')),
      amount: str(at('amount')),
      paidBy: str(at('paidBy')),
    }
  }).filter((l) => !untouched(l))
}

/** Form satırlarını komut girdisine çevirir; asıl doğrulama komutun validate adımındadır. */
export const lineInputs = (lines: readonly LineValues[]) =>
  lines.map((l) => ({
    ...(l.id ? { id: l.id } : {}),
    ...(l.kind ? { kind: l.kind } : {}),
    description: l.description,
    ...(l.amount ? { amount: l.amount } : {}),
    ...(l.paidBy ? { paidBy: l.paidBy } : {}),
  })) as TripLineInput[]

export const lineValues = (lines: readonly TripLineDto[]): LineValues[] =>
  lines.map((l) => ({
    id: l.id,
    kind: l.kind,
    description: l.description,
    amount: l.amount,
    paidBy: l.paidBy,
  }))

/** Satır tablosunun ekran verisi: düzenlenebilir belgede form satırları, değilse metin hücreleri. */
export async function lineScreen(
  _ctx: HttpRequestContext,
  values: LineValues[],
  saved: readonly TripLineDto[],
  editable: boolean
) {
  const blank = blankLine()
  // Boş belge bir satırla açılır; sonrakiler "Satır ekle" düğmesiyle gelir.
  const rows = values.length || !editable ? values : [blank]
  return {
    blank,
    rows: rows.map((l) => ({ ...l, amountText: '' })),
    cells: saved.map((l) => [optionLabel(TripLineKindOptions, l.kind), l.description, optionLabel(TripLinePaidByOptions, l.paidBy), money(l.amount)]),
    options: {
      kind: TripLineKindOptions,
      paidBy: TripLinePaidByOptions,
    },
  }
}
