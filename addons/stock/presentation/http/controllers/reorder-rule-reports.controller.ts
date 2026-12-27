/** Stok yönetimi · Yeniden sipariş kuralları: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportReorderRules,
  ListWarehouses,
  ListReorderRuleLinkChoices,
  ReorderRuleRouteOptions,
  type ReorderRuleDto,
} from '../../../contracts/index.ts'

const PREFIX = 'reorder-rules'
interface Option {
  readonly value: string
  readonly label: string
}
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? __('Listede olmayan kayıt')) : ''
const YES_NO: readonly Option[] = translated([{ value: 'true', label: 'Evet' }, { value: 'false', label: 'Hayır' }])

/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

/** Seçenekli alanların etiketleri */
async function optionsOf(ctx: HttpRequestContext) {
  const [productVariant, warehouse] = await Promise.all([
    readable(() => ctx.queries.ask(ListReorderRuleLinkChoices, { source: 'productVariant' })),
    readable(async () =>
      (await ctx.queries.ask(ListWarehouses, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
  ])
  return {
    variantId: productVariant,
    warehouseId: warehouse,
    route: ReorderRuleRouteOptions,
    active: YES_NO,
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: ReorderRuleDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Ürün'), listed: true, text: (d) => labelOf(o.variantId, d.variantId) },
  { label: __('Depo'), listed: true, text: (d) => labelOf(o.warehouseId, d.warehouseId) },
  { label: __('En az miktar'), listed: true, digits: 0, text: (d) => d.minQty },
  { label: __('En çok miktar'), listed: true, digits: 0, text: (d) => d.maxQty },
  { label: __('Sipariş katı'), listed: true, digits: 0, text: (d) => d.multipleQty ?? '' },
  { label: __('Temin yolu'), listed: true, text: (d) => labelOf(o.route, d.route) },
  { label: __('Temin süresi (gün)'), listed: false, digits: 0, text: (d) => String(d.leadDays ?? '') },
  { label: __('Etkin'), listed: false, text: (d) => labelOf(o.active, String(d.active)) },
]

const csvNumber = (v: string) => v.replace('.', ',')
function download(name: string, header: readonly string[], rows: ReadonlyArray<readonly string[]>): HttpResponse {
  return {
    kind: 'download',
    filename: `${name}-${localDate(new Date())}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv(header, rows),
  }
}
const recordRows = (columns: readonly Column[], records: readonly ReorderRuleDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportReorderRules, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
