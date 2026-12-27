/** Üretim · Planlama kuralları: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportPlanningRules,
  ListPlanningRuleLinkChoices,
  PlanningRuleProcurementOptions,
  PlanningRuleMethodOptions,
  type PlanningRuleDto,
} from '../../../contracts/index.ts'

const PREFIX = 'planning-rules'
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
  const [productVariant, stockWarehouse] = await Promise.all([
    readable(() => ctx.queries.ask(ListPlanningRuleLinkChoices, { source: 'productVariant' })),
    readable(() => ctx.queries.ask(ListPlanningRuleLinkChoices, { source: 'stockWarehouse' })),
  ])
  return {
    variantId: productVariant,
    warehouseId: stockWarehouse,
    procurement: PlanningRuleProcurementOptions,
    method: PlanningRuleMethodOptions,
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
  readonly text: (d: PlanningRuleDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Ürün'), listed: true, text: (d) => labelOf(o.variantId, d.variantId) },
  { label: __('Depo'), listed: true, text: (d) => labelOf(o.warehouseId, d.warehouseId) },
  { label: __('Tedarik şekli'), listed: true, text: (d) => labelOf(o.procurement, d.procurement) },
  { label: __('Parti kuralı'), listed: true, text: (d) => labelOf(o.method, d.method) },
  { label: __('Sabit miktar'), listed: true, digits: 0, text: (d) => d.fixedQty ?? '' },
  { label: __('Dönem (gün)'), listed: true, digits: 0, text: (d) => String(d.periodDays ?? '') },
  { label: __('En az sipariş miktarı'), listed: false, digits: 0, text: (d) => d.minQty ?? '' },
  { label: __('Kat miktarı'), listed: false, digits: 0, text: (d) => d.multipleQty ?? '' },
  { label: __('En çok sipariş miktarı'), listed: false, digits: 0, text: (d) => d.maxQty ?? '' },
  { label: __('Emniyet stoğu'), listed: false, digits: 0, text: (d) => d.safetyStock ?? '' },
  { label: __('En çok stok seviyesi'), listed: false, digits: 0, text: (d) => d.maxStock ?? '' },
  { label: __('Tedarik süresi (gün)'), listed: false, digits: 0, text: (d) => String(d.leadDays ?? '') },
  { label: __('Güvenlik payı (gün)'), listed: false, digits: 0, text: (d) => String(d.marginDays ?? '') },
  { label: __('Etkin'), listed: false, text: (d) => labelOf(o.active, String(d.active)) },
  { label: __('Notlar'), listed: false, text: (d) => d.notes },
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
const recordRows = (columns: readonly Column[], records: readonly PlanningRuleDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportPlanningRules, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
