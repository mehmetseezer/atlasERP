/** Bakım · Kontrol listesi kaydındaki satır tablosu: form okuma ve ekran değerleri (üreten: atlas make:entity). */
import { __, numberLocale } from '@atlas/kernel'
import { type HttpRequestContext } from '@atlas/sdk'
import { ChecklistLineKindOptions, type ChecklistLineDto, type ChecklistLineInput } from '../../../contracts/index.ts'
import { flag, str } from '../form-errors.ts'

export interface LineValues {
  id: string
  question: string
  kind: string
  mandatory: string
  unit: string
  minValue: string
  maxValue: string
}

const num = (v: string | null) => (v === null ? '' : Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 4 }))
interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''

/** Yeni satırın dolu gelen değerleri */
const blankLine = (): LineValues => ({
  id: '',
  question: '',
  kind: 'yes_no',
  mandatory: 'true',
  unit: '',
  minValue: '',
  maxValue: '',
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
      question: str(at('question')),
      kind: str(at('kind')),
      mandatory: flag(at('mandatory')) ? 'true' : '',
      unit: str(at('unit')),
      minValue: str(at('minValue')),
      maxValue: str(at('maxValue')),
    }
  }).filter((l) => !untouched(l))
}

/** Form satırlarını komut girdisine çevirir; asıl doğrulama komutun validate adımındadır. */
export const lineInputs = (lines: readonly LineValues[]) =>
  lines.map((l) => ({
    ...(l.id ? { id: l.id } : {}),
    question: l.question,
    ...(l.kind ? { kind: l.kind } : {}),
    mandatory: l.mandatory === 'true',
    unit: l.unit,
    ...(l.minValue ? { minValue: l.minValue } : {}),
    ...(l.maxValue ? { maxValue: l.maxValue } : {}),
  })) as ChecklistLineInput[]

export const lineValues = (lines: readonly ChecklistLineDto[]): LineValues[] =>
  lines.map((l) => ({
    id: l.id,
    question: l.question,
    kind: l.kind,
    mandatory: l.mandatory ? 'true' : '',
    unit: l.unit,
    minValue: l.minValue ?? '',
    maxValue: l.maxValue ?? '',
  }))

/** Satır tablosunun ekran verisi: düzenlenebilir belgede form satırları, değilse metin hücreleri. */
export async function lineScreen(
  _ctx: HttpRequestContext,
  values: LineValues[],
  saved: readonly ChecklistLineDto[],
  editable: boolean
) {
  const blank = blankLine()
  // Boş belge bir satırla açılır; sonrakiler "Satır ekle" düğmesiyle gelir.
  const rows = values.length || !editable ? values : [blank]
  return {
    blank,
    rows: rows.map((l) => ({ ...l, amountText: '' })),
    cells: saved.map((l) => [l.question, optionLabel(ChecklistLineKindOptions, l.kind), l.mandatory ? __('Evet') : __('Hayır'), l.unit, num(l.minValue), num(l.maxValue)]),
    options: {
      kind: ChecklistLineKindOptions,
    },
  }
}
