/** Perakende satış · Fişler: dışa aktarma (üreten: atlas make:entity). */
import { __ } from '@atlas/kernel'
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
  value ? (options.find((x) => x.value === value)?.label ?? __('Listede olmayan kayıt')) : ''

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
  { label: __('Fiş no'), text: (d) => d.number },
  { label: __('Tür'), text: (d) => labelOf(o.kind, d.kind) },
  { label: __('Durum'), text: (d) => labelOf(o.status, d.status) },
  { label: __('Kasa'), text: (d) => labelOf(o.registerId, d.registerId) },
  { label: __('Mağaza'), text: (d) => labelOf(o.storeId, d.storeId) },
  { label: __('Kasiyer'), text: (d) => labelOf(o.cashierId, d.cashierId) },
  { label: __('Tarih'), text: (d) => dmy(d.soldOn) },
  { label: __('Saat'), text: (d) => d.soldAt },
  { label: __('Matrah (TL)'), digits: 2, text: (d) => d.subtotal ?? '' },
  { label: __('İskonto (TL)'), digits: 2, text: (d) => d.discountTotal ?? '' },
  { label: __('KDV (TL)'), digits: 2, text: (d) => d.taxTotal ?? '' },
  { label: __('Toplam (TL)'), digits: 2, text: (d) => d.total ?? '' },
  { label: __('ÖKC fiş no'), text: (d) => d.ecrReceiptNo },
  { label: __('e-Arşiv no'), text: (d) => d.earchiveNo },
  { label: __('Çevrim dışı satış'), text: (d) => (d.offline ? __('Evet') : __('Hayır')) },
  { label: __('Fatura alıcısı'), text: (d) => d.buyer },
  { label: __('Kontrol notu'), text: (d) => d.reviewNote },
  { label: __('Not'), text: (d) => d.notes },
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
