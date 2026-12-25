/** Perakende satış · Vardiyalar: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportShifts,
  ListRegisters,
  ListStores,
  ListShiftLinkChoices,
  ShiftStatusOptions,
  type ShiftDto,
} from '../../../contracts/index.ts'

const PREFIX = 'shifts'
interface Option {
  readonly value: string
  readonly label: string
}
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? 'Listede olmayan kayıt') : ''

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
  const [register, store, baseUser, financeInvoice] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListRegisters, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListStores, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(() => ctx.queries.ask(ListShiftLinkChoices, { source: 'baseUser' })),
    readable(() => ctx.queries.ask(ListShiftLinkChoices, { source: 'financeInvoice' })),
  ])
  return {
    registerId: register,
    storeId: store,
    cashierId: baseUser,
    status: ShiftStatusOptions,
    approvedById: baseUser,
    invoiceId: financeInvoice,
    returnInvoiceId: financeInvoice,
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: ShiftDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: 'Vardiya no', listed: true, text: (d) => d.number },
  { label: 'Kasa', listed: true, text: (d) => labelOf(o.registerId, d.registerId) },
  { label: 'Mağaza', listed: true, text: (d) => labelOf(o.storeId, d.storeId) },
  { label: 'Kasiyer', listed: true, text: (d) => labelOf(o.cashierId, d.cashierId) },
  { label: 'Durum', listed: true, text: (d) => labelOf(o.status, d.status) },
  { label: 'Açılış', listed: true, text: (d) => d.openedAt },
  { label: 'Kasa devir tutarı (TL)', listed: false, digits: 2, text: (d) => d.openingCash },
  { label: 'Kapanış', listed: false, text: (d) => d.closedAt },
  { label: 'Beklenen nakit (TL)', listed: false, digits: 2, text: (d) => d.expectedCash ?? '' },
  { label: 'Sayılan nakit (TL)', listed: false, digits: 2, text: (d) => d.countedCash ?? '' },
  { label: 'Fark (TL)', listed: false, digits: 2, text: (d) => d.difference ?? '' },
  { label: 'Farkı onaylayan', listed: false, text: (d) => labelOf(o.approvedById, d.approvedById) },
  { label: 'Z raporu no', listed: false, text: (d) => d.zReportNo },
  { label: 'Fiş sayısı', listed: false, digits: 0, text: (d) => String(d.receiptCount ?? '') },
  { label: 'Satış (TL)', listed: false, digits: 2, text: (d) => d.salesTotal ?? '' },
  { label: 'İade (TL)', listed: false, digits: 2, text: (d) => d.returnTotal ?? '' },
  { label: 'Net nakit (TL)', listed: false, digits: 2, text: (d) => d.cashTotal ?? '' },
  { label: 'Net kart (TL)', listed: false, digits: 2, text: (d) => d.cardTotal ?? '' },
  { label: 'Hediye çeki (TL)', listed: false, digits: 2, text: (d) => d.giftTotal ?? '' },
  { label: 'Toplu fatura', listed: false, text: (d) => labelOf(o.invoiceId, d.invoiceId) },
  { label: 'Toplu iade faturası', listed: false, text: (d) => labelOf(o.returnInvoiceId, d.returnInvoiceId) },
  { label: 'Aktarım hatası', listed: false, text: (d) => d.postError },
  { label: 'Not', listed: false, text: (d) => d.note },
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
const recordRows = (columns: readonly Column[], records: readonly ShiftDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportShifts, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
