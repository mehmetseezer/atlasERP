/** Nakliye · Nakliyeciler: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __, decimalText, translated } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportCarriers,
  ListCarrierLinkChoices,
  CarrierKindOptions,
  CarrierLicenceOptions,
  type CarrierDto,
} from '../../../contracts/index.ts'

const PREFIX = 'carriers'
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
  const [contactsPartner] = await Promise.all([
    readable(() => ctx.queries.ask(ListCarrierLinkChoices, { source: 'contactsPartner' })),
  ])
  return {
    partnerId: contactsPartner,
    kind: CarrierKindOptions,
    licence: CarrierLicenceOptions,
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
  readonly text: (d: CarrierDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Cari'), listed: false, text: (d) => labelOf(o.partnerId, d.partnerId) },
  { label: __('Ad'), listed: true, text: (d) => d.name },
  { label: __('Tür'), listed: true, text: (d) => labelOf(o.kind, d.kind) },
  { label: __('Yetki belgesi'), listed: true, text: (d) => labelOf(o.licence, d.licence) },
  { label: __('Yetki belgesi no'), listed: false, text: (d) => d.licenceNo },
  { label: __('Aranacak kişi'), listed: true, text: (d) => d.contactName },
  { label: __('Telefon'), listed: true, text: (d) => d.phone },
  { label: __('Çalıştığı bölgeler'), listed: true, text: (d) => d.regions },
  { label: __('Etkin'), listed: true, text: (d) => labelOf(o.active, String(d.active)) },
  { label: __('Notlar'), listed: false, text: (d) => d.notes },
]

const csvNumber = decimalText
function download(name: string, header: readonly string[], rows: ReadonlyArray<readonly string[]>): HttpResponse {
  return {
    kind: 'download',
    filename: `${name}-${localDate(new Date())}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv(header, rows),
  }
}
const recordRows = (columns: readonly Column[], records: readonly CarrierDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportCarriers, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
