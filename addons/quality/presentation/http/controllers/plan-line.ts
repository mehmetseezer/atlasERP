/** Kalite · Kontrol planı kaydındaki satır tablosu: form okuma ve ekran değerleri (üreten: atlas make:entity). */
import { __, numberLocale } from '@atlas/kernel'
import { type HttpRequestContext } from '@atlas/sdk'
import { PlanLineKindOptions, type PlanLineDto, type PlanLineInput } from '../../../contracts/index.ts'
import { flag, str } from '../form-errors.ts'

export interface LineValues {
  id: string
  name: string
  kind: string
  unit: string
  nominal: string
  lowerLimit: string
  upperLimit: string
  choices: string
  accepted: string
  critical: string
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
  name: '',
  kind: 'pass_fail',
  unit: '',
  nominal: '',
  lowerLimit: '',
  upperLimit: '',
  choices: '',
  accepted: '',
  critical: '',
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
      name: str(at('name')),
      kind: str(at('kind')),
      unit: str(at('unit')),
      nominal: str(at('nominal')),
      lowerLimit: str(at('lowerLimit')),
      upperLimit: str(at('upperLimit')),
      choices: str(at('choices')),
      accepted: str(at('accepted')),
      critical: flag(at('critical')) ? 'true' : '',
    }
  }).filter((l) => !untouched(l))
}

/** Form satırlarını komut girdisine çevirir; asıl doğrulama komutun validate adımındadır. */
export const lineInputs = (lines: readonly LineValues[]) =>
  lines.map((l) => ({
    ...(l.id ? { id: l.id } : {}),
    name: l.name,
    ...(l.kind ? { kind: l.kind } : {}),
    unit: l.unit,
    ...(l.nominal ? { nominal: l.nominal } : {}),
    ...(l.lowerLimit ? { lowerLimit: l.lowerLimit } : {}),
    ...(l.upperLimit ? { upperLimit: l.upperLimit } : {}),
    choices: l.choices,
    accepted: l.accepted,
    critical: l.critical === 'true',
  })) as PlanLineInput[]

export const lineValues = (lines: readonly PlanLineDto[]): LineValues[] =>
  lines.map((l) => ({
    id: l.id,
    name: l.name,
    kind: l.kind,
    unit: l.unit,
    nominal: l.nominal ?? '',
    lowerLimit: l.lowerLimit ?? '',
    upperLimit: l.upperLimit ?? '',
    choices: l.choices,
    accepted: l.accepted,
    critical: l.critical ? 'true' : '',
  }))

/** Satır tablosunun ekran verisi: düzenlenebilir belgede form satırları, değilse metin hücreleri. */
export async function lineScreen(
  _ctx: HttpRequestContext,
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
    cells: saved.map((l) => [l.name, optionLabel(PlanLineKindOptions, l.kind), l.unit, num(l.nominal), num(l.lowerLimit), num(l.upperLimit), l.choices, l.accepted, l.critical ? __('Evet') : __('Hayır')]),
    options: {
      kind: PlanLineKindOptions,
    },
  }
}
