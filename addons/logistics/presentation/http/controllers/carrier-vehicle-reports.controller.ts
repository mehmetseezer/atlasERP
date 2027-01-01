/** Nakliye · Dış araçlar: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __, decimalText, translated } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportCarrierVehicles,
  ListCarriers,
  CarrierVehicleOwnershipOptions,
  CarrierVehicleBodyOptions,
  type CarrierVehicleDto,
} from '../../../contracts/index.ts'

const PREFIX = 'carrier-vehicles'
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
  const [carrier] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListCarriers, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
    ),
  ])
  return {
    carrierId: carrier,
    ownership: CarrierVehicleOwnershipOptions,
    body: CarrierVehicleBodyOptions,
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
  readonly text: (d: CarrierVehicleDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Plaka'), listed: true, text: (d) => d.plate },
  { label: __('Nakliyeci'), listed: true, text: (d) => labelOf(o.carrierId, d.carrierId) },
  { label: __('Aracın sahibi'), listed: true, text: (d) => labelOf(o.ownership, d.ownership) },
  { label: __('Ruhsat sahibi'), listed: true, text: (d) => d.ownerName },
  { label: __('Araç tipi'), listed: true, text: (d) => labelOf(o.body, d.body) },
  { label: __('Dorse plakası'), listed: true, text: (d) => d.trailerPlate },
  { label: __('Taşıma kapasitesi (kg)'), listed: false, digits: 0, text: (d) => String(d.capacityKg ?? '') },
  { label: __('Etkin'), listed: false, text: (d) => labelOf(o.active, String(d.active)) },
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
const recordRows = (columns: readonly Column[], records: readonly CarrierVehicleDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportCarrierVehicles, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
