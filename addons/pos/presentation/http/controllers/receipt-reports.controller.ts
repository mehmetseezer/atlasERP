/** Perakende satış · Fişler: dışa aktarma (üreten: atlas make:entity). */
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportReceipts,
  ReceiptKindOptions,
  ReceiptStatusOptions,
  type ReceiptDto,
} from '../../../contracts/index.ts'
import { posNames } from '../names.ts'

const PREFIX = 'receipts'
interface Option {
  readonly value: string
  readonly label: string
}
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? 'Listede olmayan kayıt') : ''

/** Seçenekli alanların etiketleri */
async function optionsOf(ctx: HttpRequestContext) {
  const names = await posNames(ctx)
  return { kind: ReceiptKindOptions, status: ReceiptStatusOptions, registerId: names.registers, storeId: names.stores, cashierId: names.cashiers }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: ReceiptDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: 'Fiş no', text: (d) => d.number },
  { label: 'Tür', text: (d) => labelOf(o.kind, d.kind) },
  { label: 'Durum', text: (d) => labelOf(o.status, d.status) },
  { label: 'Kasa', text: (d) => labelOf(o.registerId, d.registerId) },
  { label: 'Mağaza', text: (d) => labelOf(o.storeId, d.storeId) },
  { label: 'Kasiyer', text: (d) => labelOf(o.cashierId, d.cashierId) },
  { label: 'Tarih', text: (d) => dmy(d.soldOn) },
  { label: 'Saat', text: (d) => d.soldAt },
  { label: 'Matrah (TL)', digits: 2, text: (d) => d.subtotal ?? '' },
  { label: 'İskonto (TL)', digits: 2, text: (d) => d.discountTotal ?? '' },
  { label: 'KDV (TL)', digits: 2, text: (d) => d.taxTotal ?? '' },
  { label: 'Toplam (TL)', digits: 2, text: (d) => d.total ?? '' },
  { label: 'ÖKC fiş no', text: (d) => d.ecrReceiptNo },
  { label: 'e-Arşiv no', text: (d) => d.earchiveNo },
  { label: 'Çevrim dışı satış', text: (d) => (d.offline ? 'Evet' : 'Hayır') },
  { label: 'Fatura alıcısı', text: (d) => d.buyer },
  { label: 'Kontrol notu', text: (d) => d.reviewNote },
  { label: 'Not', text: (d) => d.notes },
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
const recordRows = (columns: readonly Column[], records: readonly ReceiptDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportReceipts, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
