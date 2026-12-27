/** Müşteri ilişkileri · Fırsat kaydındaki satır tablosu: form okuma ve ekran değerleri (üreten: atlas make:entity). */
import { AuthorizationError, __, numberLocale } from '@atlas/kernel'
import { type HttpRequestContext } from '@atlas/sdk'
import { ListOpportunityLinkChoices, type OpportunityLineDto, type OpportunityLineInput } from '../../../contracts/index.ts'
import { str } from '../form-errors.ts'

export interface LineValues {
  id: string
  variantId: string
  qty: string
  unitPrice: string
}

const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 })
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
const productVariantOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListOpportunityLinkChoices, { source: 'productVariant' }))

/** Yeni satırın dolu gelen değerleri */
const blankLine = (): LineValues => ({
  id: '',
  variantId: '',
  qty: '1',
  unitPrice: '',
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
      qty: str(at('qty')),
      unitPrice: str(at('unitPrice')),
    }
  }).filter((l) => !untouched(l))
}

/** Form satırlarını komut girdisine çevirir; asıl doğrulama komutun validate adımındadır. */
export const lineInputs = (lines: readonly LineValues[]) =>
  lines.map((l) => ({
    ...(l.id ? { id: l.id } : {}),
    ...(l.variantId ? { variantId: l.variantId } : {}),
    ...(l.qty ? { qty: l.qty } : {}),
    ...(l.unitPrice ? { unitPrice: l.unitPrice } : {}),
  })) as OpportunityLineInput[]

export const lineValues = (lines: readonly OpportunityLineDto[]): LineValues[] =>
  lines.map((l) => ({
    id: l.id,
    variantId: l.variantId,
    qty: l.qty,
    unitPrice: l.unitPrice,
  }))

/** Satır tablosunun ekran verisi: düzenlenebilir belgede form satırları, değilse metin hücreleri. */
export async function lineScreen(
  ctx: HttpRequestContext,
  values: LineValues[],
  saved: readonly OpportunityLineDto[],
  editable: boolean
) {
  const [productVariantChoices] = await Promise.all([productVariantOptions(ctx)])
  const blank = blankLine()
  // Boş belge bir satırla açılır; sonrakiler "Satır ekle" düğmesiyle gelir.
  const rows = values.length || !editable ? values : [blank]
  return {
    blank,
    rows: rows.map((l) => ({ ...l, amountText: money(saved.find((s) => s.id === l.id)?.amount ?? null) })),
    cells: saved.map((l) => [optionLabel(withCurrent(productVariantChoices, l.variantId), l.variantId), num(l.qty), money(l.unitPrice), money(l.amount)]),
    options: {
      variantId: withCurrent(productVariantChoices, ...values.map((l) => l.variantId)),
    },
  }
}
