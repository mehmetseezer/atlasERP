/** Nakliye · Belgeler: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, decimalText } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportDocuments,
  ListCarriers,
  ListCarrierVehicles,
  ListCarrierDrivers,
  ListDocumentLinkChoices,
  DocumentMachine,
  DocumentOwnerOptions,
  DocumentTypeOptions,
  type DocumentDto,
} from '../../../contracts/index.ts'

const PREFIX = 'documents'
interface Option {
  readonly value: string
  readonly label: string
}
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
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
  const [carrier, carrierVehicle, carrierDriver, fleetVehicle, fleetDriver, baseUser] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListCarriers, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListCarrierVehicles, {})).map((d) => ({ value: d.id, label: d.plate || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListCarrierDrivers, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
    ),
    readable(() => ctx.queries.ask(ListDocumentLinkChoices, { source: 'fleetVehicle' })),
    readable(() => ctx.queries.ask(ListDocumentLinkChoices, { source: 'fleetDriver' })),
    readable(() => ctx.queries.ask(ListDocumentLinkChoices, { source: 'baseUser' })),
  ])
  return {
    owner: DocumentOwnerOptions,
    carrierId: carrier,
    carrierVehicleId: carrierVehicle,
    carrierDriverId: carrierDriver,
    vehicleId: fleetVehicle,
    driverId: fleetDriver,
    type: DocumentTypeOptions,
    responsibleId: baseUser,
    status: DocumentMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: DocumentDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Kayıt no'), listed: false, text: (d) => d.number },
  { label: __('Kime ait'), listed: true, text: (d) => labelOf(o.owner, d.owner) },
  { label: __('Nakliyeci'), listed: true, text: (d) => labelOf(o.carrierId, d.carrierId) },
  { label: __('Dış araç'), listed: true, text: (d) => labelOf(o.carrierVehicleId, d.carrierVehicleId) },
  { label: __('Dış şoför'), listed: true, text: (d) => labelOf(o.carrierDriverId, d.carrierDriverId) },
  { label: __('Kendi aracımız'), listed: true, text: (d) => labelOf(o.vehicleId, d.vehicleId) },
  { label: __('Kendi sürücümüz'), listed: true, text: (d) => labelOf(o.driverId, d.driverId) },
  { label: __('Belge'), listed: true, text: (d) => labelOf(o.type, d.type) },
  { label: __('Açıklama'), listed: false, text: (d) => d.title },
  { label: __('Belge no'), listed: true, text: (d) => d.documentNo },
  { label: __('Başlangıç'), listed: false, text: (d) => dmy(d.validFrom) },
  { label: __('Geçerlilik bitişi'), listed: true, text: (d) => dmy(d.validTo) },
  { label: __('Takip eden'), listed: true, text: (d) => labelOf(o.responsibleId, d.responsibleId) },
  { label: __('Notlar'), listed: false, text: (d) => d.notes },
  { label: __('Durum'), listed: true, text: (d) => labelOf(o.status, d.status) },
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
const recordRows = (columns: readonly Column[], records: readonly DocumentDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportDocuments, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
