/** Üretim · Rota kaydındaki satır tablosu: form okuma ve ekran değerleri (üreten: atlas make:entity). */
import { AuthorizationError, __, numberLocale } from '@atlas/kernel'
import { type HttpRequestContext } from '@atlas/sdk'
import { ListWorkcenters, ListRoutingLinkChoices, type RoutingLineDto, type RoutingLineInput } from '../../../contracts/index.ts'
import { flag, str } from '../form-errors.ts'

export interface LineValues {
  id: string
  name: string
  workcenterId: string
  setupMinutes: string
  runMinutes: string
  qualityCheck: string
  serviceVariantId: string
}

const num = (v: string | null) => (v === null ? '' : Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 4 }))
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
const workcenterOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListWorkcenters, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const productVariantOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListRoutingLinkChoices, { source: 'productVariant' }))

/** Yeni satırın dolu gelen değerleri */
const blankLine = (): LineValues => ({
  id: '',
  name: '',
  workcenterId: '',
  setupMinutes: '0',
  runMinutes: '0',
  qualityCheck: '',
  serviceVariantId: '',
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
      workcenterId: str(at('workcenterId')),
      setupMinutes: str(at('setupMinutes')),
      runMinutes: str(at('runMinutes')),
      qualityCheck: flag(at('qualityCheck')) ? 'true' : '',
      serviceVariantId: str(at('serviceVariantId')),
    }
  }).filter((l) => !untouched(l))
}

/** Form satırlarını komut girdisine çevirir; asıl doğrulama komutun validate adımındadır. */
export const lineInputs = (lines: readonly LineValues[]) =>
  lines.map((l) => ({
    ...(l.id ? { id: l.id } : {}),
    name: l.name,
    ...(l.workcenterId ? { workcenterId: l.workcenterId } : {}),
    ...(l.setupMinutes ? { setupMinutes: l.setupMinutes } : {}),
    ...(l.runMinutes ? { runMinutes: l.runMinutes } : {}),
    qualityCheck: l.qualityCheck === 'true',
    ...(l.serviceVariantId ? { serviceVariantId: l.serviceVariantId } : {}),
  })) as RoutingLineInput[]

export const lineValues = (lines: readonly RoutingLineDto[]): LineValues[] =>
  lines.map((l) => ({
    id: l.id,
    name: l.name,
    workcenterId: l.workcenterId,
    setupMinutes: l.setupMinutes,
    runMinutes: l.runMinutes,
    qualityCheck: l.qualityCheck ? 'true' : '',
    serviceVariantId: l.serviceVariantId ?? '',
  }))

/** Satır tablosunun ekran verisi: düzenlenebilir belgede form satırları, değilse metin hücreleri. */
export async function lineScreen(
  ctx: HttpRequestContext,
  values: LineValues[],
  saved: readonly RoutingLineDto[],
  editable: boolean
) {
  const [workcenterChoices, productVariantChoices] = await Promise.all([workcenterOptions(ctx), productVariantOptions(ctx)])
  const blank = blankLine()
  // Boş belge bir satırla açılır; sonrakiler "Satır ekle" düğmesiyle gelir.
  const rows = values.length || !editable ? values : [blank]
  return {
    blank,
    rows: rows.map((l) => ({ ...l, amountText: '' })),
    cells: saved.map((l) => [l.name, optionLabel(withCurrent(workcenterChoices, l.workcenterId), l.workcenterId), num(l.setupMinutes), num(l.runMinutes), l.qualityCheck ? __('Evet') : __('Hayır'), optionLabel(withCurrent(productVariantChoices, l.serviceVariantId ?? ''), l.serviceVariantId)]),
    options: {
      workcenterId: withCurrent(workcenterChoices, ...values.map((l) => l.workcenterId)),
      serviceVariantId: withCurrent(productVariantChoices, ...values.map((l) => l.serviceVariantId)),
    },
  }
}
