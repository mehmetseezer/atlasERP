/** Perakende satış · Vardiyalar: dışa aktarma (üreten: atlas make:entity). */
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportShifts,
  ShiftStatusOptions,
  type ShiftDto,
} from '../../../contracts/index.ts'
import { moment } from '../format.ts'
import { posNames } from '../names.ts'

const PREFIX = 'shifts'
interface Option {
  readonly value: string
  readonly label: string
}
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? 'Listede olmayan kayıt') : ''

/** Seçenekli alanların etiketleri */
async function optionsOf(ctx: HttpRequestContext) {
  const names = await posNames(ctx)
  return { registerId: names.registers, storeId: names.stores, cashierId: names.cashiers, status: ShiftStatusOptions }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: ShiftDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: 'Vardiya no', text: (d) => d.number },
  { label: 'Kasa', text: (d) => labelOf(o.registerId, d.registerId) },
  { label: 'Mağaza', text: (d) => labelOf(o.storeId, d.storeId) },
  { label: 'Kasiyer', text: (d) => labelOf(o.cashierId, d.cashierId) },
  { label: 'Durum', text: (d) => labelOf(o.status, d.status) },
  { label: 'Açılış', text: (d) => moment(d.openedAt) },
  { label: 'Kasa devir tutarı (TL)', digits: 2, text: (d) => d.openingCash },
  { label: 'Kapanış', text: (d) => moment(d.closedAt) },
  { label: 'Beklenen nakit (TL)', digits: 2, text: (d) => d.expectedCash ?? '' },
  { label: 'Sayılan nakit (TL)', digits: 2, text: (d) => d.countedCash ?? '' },
  { label: 'Fark (TL)', digits: 2, text: (d) => d.difference ?? '' },
  { label: 'Farkı onaylayan', text: (d) => labelOf(o.cashierId, d.approvedById) },
  { label: 'Z raporu no', text: (d) => d.zReportNo },
  { label: 'Fiş sayısı', digits: 0, text: (d) => String(d.receiptCount ?? '') },
  { label: 'Satış (TL)', digits: 2, text: (d) => d.salesTotal ?? '' },
  { label: 'İade (TL)', digits: 2, text: (d) => d.returnTotal ?? '' },
  { label: 'Net nakit (TL)', digits: 2, text: (d) => d.cashTotal ?? '' },
  { label: 'Net kart (TL)', digits: 2, text: (d) => d.cardTotal ?? '' },
  { label: 'Hediye çeki (TL)', digits: 2, text: (d) => d.giftTotal ?? '' },
  { label: 'Aktarım hatası', text: (d) => d.postError },
  { label: 'Not', text: (d) => d.note },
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
