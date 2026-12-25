/** Perakende satış · Fişler: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportReceipts,
  ListShifts,
  ListRegisters,
  ListStores,
  ListReceiptLinkChoices,
  ReceiptKindOptions,
  ReceiptStatusOptions,
  type ReceiptDto,
} from '../../../contracts/index.ts'

const PREFIX = 'receipts'
interface Option {
  readonly value: string
  readonly label: string
}
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? 'Listede olmayan kayıt') : ''
const YES_NO: readonly Option[] = [{ value: 'true', label: 'Evet' }, { value: 'false', label: 'Hayır' }]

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
  const [shift, register, store, baseUser, contactsPartner] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListShifts, {})).map((d) => ({ value: d.id, label: d.number || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListRegisters, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListStores, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(() => ctx.queries.ask(ListReceiptLinkChoices, { source: 'baseUser' })),
    readable(() => ctx.queries.ask(ListReceiptLinkChoices, { source: 'contactsPartner' })),
  ])
  return {
    kind: ReceiptKindOptions,
    status: ReceiptStatusOptions,
    shiftId: shift,
    registerId: register,
    storeId: store,
    cashierId: baseUser,
    partnerId: contactsPartner,
    offline: YES_NO,
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: ReceiptDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: 'Fiş no', listed: true, text: (d) => d.number },
  { label: 'Tür', listed: true, text: (d) => labelOf(o.kind, d.kind) },
  { label: 'Durum', listed: true, text: (d) => labelOf(o.status, d.status) },
  { label: 'Vardiya', listed: true, text: (d) => labelOf(o.shiftId, d.shiftId) },
  { label: 'Kasa', listed: true, text: (d) => labelOf(o.registerId, d.registerId) },
  { label: 'Mağaza', listed: true, text: (d) => labelOf(o.storeId, d.storeId) },
  { label: 'Kasiyer', listed: false, text: (d) => labelOf(o.cashierId, d.cashierId) },
  { label: 'Müşteri', listed: false, text: (d) => labelOf(o.partnerId, d.partnerId) },
  { label: 'Tarih', listed: false, text: (d) => dmy(d.soldOn) },
  { label: 'Saat', listed: false, text: (d) => d.soldAt },
  { label: 'Matrah (TL)', listed: false, digits: 2, text: (d) => d.subtotal ?? '' },
  { label: 'İskonto (TL)', listed: false, digits: 2, text: (d) => d.discountTotal ?? '' },
  { label: 'KDV (TL)', listed: false, digits: 2, text: (d) => d.taxTotal ?? '' },
  { label: 'Toplam (TL)', listed: false, digits: 2, text: (d) => d.total ?? '' },
  { label: 'ÖKC fiş no', listed: false, text: (d) => d.ecrReceiptNo },
  { label: 'ÖKC durumu', listed: false, text: (d) => d.ecrStatus },
  { label: 'e-Arşiv no', listed: false, text: (d) => d.earchiveNo },
  { label: 'İade edilen fiş', listed: false, text: (d) => d.originalId },
  { label: 'Hediye çeki', listed: false, text: (d) => d.giftCardId },
  { label: 'Onaylayan', listed: false, text: (d) => d.approvedById },
  { label: 'Çevrim dışı satış', listed: false, text: (d) => labelOf(o.offline, String(d.offline)) },
  { label: 'İşlem kimliği', listed: false, text: (d) => d.offlineUuid },
  { label: 'Fatura alıcısı', listed: false, text: (d) => d.buyer },
  { label: 'Kontrol notu', listed: false, text: (d) => d.reviewNote },
  { label: 'Not', listed: false, text: (d) => d.notes },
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
