/** Filo · Km okumaları: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportOdometerLogs,
  ListVehicles,
  ListOdometerLogLinkChoices,
  OdometerLogSourceOptions,
  type OdometerLogDto,
} from '../../../contracts/index.ts'

const PREFIX = 'odometer-logs'
interface Option {
  readonly value: string
  readonly label: string
}
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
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
  const [vehicle, baseUser] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListVehicles, {})).map((d) => ({ value: d.id, label: d.plate || d.id }))
    ),
    readable(() => ctx.queries.ask(ListOdometerLogLinkChoices, { source: 'baseUser' })),
  ])
  return {
    vehicleId: vehicle,
    driverUserId: baseUser,
    replaced: YES_NO,
    source: OdometerLogSourceOptions,
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: OdometerLogDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Araç'), listed: true, text: (d) => labelOf(o.vehicleId, d.vehicleId) },
  { label: __('Sürücünün kullanıcısı'), listed: true, text: (d) => labelOf(o.driverUserId, d.driverUserId) },
  { label: __('Okuma tarihi'), listed: true, text: (d) => dmy(d.readOn) },
  { label: __('Km göstergesi'), listed: true, digits: 0, text: (d) => String(d.value ?? '') },
  { label: __('Sayaç değişti ya da sıfırlandı'), listed: true, text: (d) => labelOf(o.replaced, String(d.replaced)) },
  { label: __('Toplam km'), listed: true, digits: 0, text: (d) => String(d.totalKm ?? '') },
  { label: __('Kaynak'), listed: false, text: (d) => labelOf(o.source, d.source) },
  { label: __('Kaynak kayıt'), listed: false, text: (d) => d.sourceId },
  { label: __('Not'), listed: false, text: (d) => d.note },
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
const recordRows = (columns: readonly Column[], records: readonly OdometerLogDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportOdometerLogs, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
