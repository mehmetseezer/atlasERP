/** Kalite · Kontrol planları: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportPlans,
  ListAqlTables,
  ListPlanLinkChoices,
  PlanTriggerOptions,
  PlanSamplingOptions,
  type PlanDto,
} from '../../../contracts/index.ts'

const PREFIX = 'plans'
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
  const [productProduct, productCategory, contactsPartner, aqlTable, baseUser] = await Promise.all([
    readable(() => ctx.queries.ask(ListPlanLinkChoices, { source: 'productProduct' })),
    readable(() => ctx.queries.ask(ListPlanLinkChoices, { source: 'productCategory' })),
    readable(() => ctx.queries.ask(ListPlanLinkChoices, { source: 'contactsPartner' })),
    readable(async () =>
      (await ctx.queries.ask(ListAqlTables, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(() => ctx.queries.ask(ListPlanLinkChoices, { source: 'baseUser' })),
  ])
  return {
    trigger: PlanTriggerOptions,
    productId: productProduct,
    categoryId: productCategory,
    supplierId: contactsPartner,
    sampling: PlanSamplingOptions,
    aqlTableId: aqlTable,
    blocksShipment: YES_NO,
    inspectorId: baseUser,
    rejectNotifyId: baseUser,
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
  readonly text: (d: PlanDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Kod'), listed: true, text: (d) => d.code },
  { label: __('Ad'), listed: true, text: (d) => d.name },
  { label: __('Kontrol noktası'), listed: true, text: (d) => labelOf(o.trigger, d.trigger) },
  { label: __('Ürün'), listed: true, text: (d) => labelOf(o.productId, d.productId) },
  { label: __('Ürün kategorisi'), listed: true, text: (d) => labelOf(o.categoryId, d.categoryId) },
  { label: __('Tedarikçi'), listed: true, text: (d) => labelOf(o.supplierId, d.supplierId) },
  { label: __('İş merkezi'), listed: false, text: (d) => d.workcenterId },
  { label: __('Örnekleme'), listed: false, text: (d) => labelOf(o.sampling, d.sampling) },
  { label: __('Numune (adet ya da %)'), listed: false, digits: 0, text: (d) => d.sampleValue ?? '' },
  { label: __('AQL tablosu'), listed: false, text: (d) => labelOf(o.aqlTableId, d.aqlTableId) },
  { label: __('Muayene geçmeden sevk edilemez'), listed: false, text: (d) => labelOf(o.blocksShipment, String(d.blocksShipment)) },
  { label: __('Kontrolcü'), listed: false, text: (d) => labelOf(o.inspectorId, d.inspectorId) },
  { label: __('Ret bildirimi alacak kişi'), listed: false, text: (d) => labelOf(o.rejectNotifyId, d.rejectNotifyId) },
  { label: __('TSE belge no'), listed: false, text: (d) => d.certificateNo },
  { label: __('Talimat'), listed: false, text: (d) => d.notes },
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
const recordRows = (columns: readonly Column[], records: readonly PlanDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportPlans, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
