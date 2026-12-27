/** Sabit kıymetler · Değer artışları: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportImprovements,
  ListAssets,
  ListImprovementLinkChoices,
  ImprovementMachine,
  type ImprovementDto,
} from '../../../contracts/index.ts'

const PREFIX = 'improvements'
interface Option {
  readonly value: string
  readonly label: string
}
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? __('Listede olmayan kayıt')) : ''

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
  const [asset, financeVendorBill] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListAssets, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(() => ctx.queries.ask(ListImprovementLinkChoices, { source: 'financeVendorBill' })),
  ])
  return {
    assetId: asset,
    vendorBillId: financeVendorBill,
    status: ImprovementMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: ImprovementDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('İşlem no'), listed: true, text: (d) => d.number },
  { label: __('Sabit kıymet'), listed: true, text: (d) => labelOf(o.assetId, d.assetId) },
  { label: __('Tarih'), listed: true, text: (d) => dmy(d.happenedOn) },
  { label: __('Tutar (KDV hariç, TL)'), listed: true, digits: 2, text: (d) => d.amount },
  { label: __('Ömre eklenen ay'), listed: true, digits: 0, text: (d) => String(d.extraLifeMonths ?? '') },
  { label: __('Açıklama'), listed: true, text: (d) => d.description },
  { label: __('Alış faturası'), listed: false, text: (d) => labelOf(o.vendorBillId, d.vendorBillId) },
  { label: __('Not'), listed: false, text: (d) => d.notes },
  { label: __('Durum'), listed: true, text: (d) => labelOf(o.status, d.status) },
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
const recordRows = (columns: readonly Column[], records: readonly ImprovementDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportImprovements, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
