/** Perakende satış · Vardiyalar: dışa aktarma (üreten: atlas make:entity). */
import { __ } from '@atlas/kernel'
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
  value ? (options.find((x) => x.value === value)?.label ?? __('Listede olmayan kayıt')) : ''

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
  { label: __('Vardiya no'), text: (d) => d.number },
  { label: __('Kasa'), text: (d) => labelOf(o.registerId, d.registerId) },
  { label: __('Mağaza'), text: (d) => labelOf(o.storeId, d.storeId) },
  { label: __('Kasiyer'), text: (d) => labelOf(o.cashierId, d.cashierId) },
  { label: __('Durum'), text: (d) => labelOf(o.status, d.status) },
  { label: __('Açılış'), text: (d) => moment(d.openedAt) },
  { label: __('Kasa devir tutarı (TL)'), digits: 2, text: (d) => d.openingCash },
  { label: __('Kapanış'), text: (d) => moment(d.closedAt) },
  { label: __('Beklenen nakit (TL)'), digits: 2, text: (d) => d.expectedCash ?? '' },
  { label: __('Sayılan nakit (TL)'), digits: 2, text: (d) => d.countedCash ?? '' },
  { label: __('Fark (TL)'), digits: 2, text: (d) => d.difference ?? '' },
  { label: __('Farkı onaylayan'), text: (d) => labelOf(o.cashierId, d.approvedById) },
  { label: __('Z raporu no'), text: (d) => d.zReportNo },
  { label: __('Fiş sayısı'), digits: 0, text: (d) => String(d.receiptCount ?? '') },
  { label: __('Satış (TL)'), digits: 2, text: (d) => d.salesTotal ?? '' },
  { label: __('İade (TL)'), digits: 2, text: (d) => d.returnTotal ?? '' },
  { label: __('Net nakit (TL)'), digits: 2, text: (d) => d.cashTotal ?? '' },
  { label: __('Net kart (TL)'), digits: 2, text: (d) => d.cardTotal ?? '' },
  { label: __('Hediye çeki (TL)'), digits: 2, text: (d) => d.giftTotal ?? '' },
  { label: __('Aktarım hatası'), text: (d) => d.postError },
  { label: __('Not'), text: (d) => d.note },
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
