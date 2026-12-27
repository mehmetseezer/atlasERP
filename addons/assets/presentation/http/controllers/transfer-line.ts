/** Sabit kıymetler · Kıymet transferi kaydındaki satır tablosu: form okuma ve ekran değerleri (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { type HttpRequestContext } from '@atlas/sdk'
import { ListAssets, type TransferLineDto, type TransferLineInput } from '../../../contracts/index.ts'
import { str } from '../form-errors.ts'

export interface LineValues {
  id: string
  assetId: string
  note: string
}

interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''
/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

/** Kayıtlı bağlantı listede yoksa (pasif ya da izinsiz) kaybolmasın diye seçenek olarak eklenir. */
const withCurrent = (options: Option[], ...values: string[]): Option[] => [
  ...options,
  ...[...new Set(values)]
    .filter((v) => v && !options.some((o) => o.value === v))
    .map((value) => ({ value, label: __('Listede olmayan kayıt') })),
]
const assetOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListAssets, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )

/** Yeni satırın dolu gelen değerleri */
const blankLine = (): LineValues => ({
  id: '',
  assetId: '',
  note: '',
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
      assetId: str(at('assetId')),
      note: str(at('note')),
    }
  }).filter((l) => !untouched(l))
}

/** Form satırlarını komut girdisine çevirir; asıl doğrulama komutun validate adımındadır. */
export const lineInputs = (lines: readonly LineValues[]) =>
  lines.map((l) => ({
    ...(l.id ? { id: l.id } : {}),
    ...(l.assetId ? { assetId: l.assetId } : {}),
    note: l.note,
  })) as TransferLineInput[]

export const lineValues = (lines: readonly TransferLineDto[]): LineValues[] =>
  lines.map((l) => ({
    id: l.id,
    assetId: l.assetId,
    note: l.note,
  }))

/** Satır tablosunun ekran verisi: düzenlenebilir belgede form satırları, değilse metin hücreleri. */
export async function lineScreen(
  ctx: HttpRequestContext,
  values: LineValues[],
  saved: readonly TransferLineDto[],
  editable: boolean
) {
  const [assetChoices] = await Promise.all([assetOptions(ctx)])
  const blank = blankLine()
  // Boş belge bir satırla açılır; sonrakiler "Satır ekle" düğmesiyle gelir.
  const rows = values.length || !editable ? values : [blank]
  return {
    blank,
    rows: rows.map((l) => ({ ...l, amountText: '' })),
    cells: saved.map((l) => [optionLabel(withCurrent(assetChoices, l.assetId), l.assetId), l.note]),
    options: {
      assetId: withCurrent(assetChoices, ...values.map((l) => l.assetId)),
    },
  }
}
