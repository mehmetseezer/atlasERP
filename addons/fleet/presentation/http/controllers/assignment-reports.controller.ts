/** Filo · Sürücü atamaları: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportAssignments,
  ListVehicles,
  ListDrivers,
  ListAssignmentLinkChoices,
  type AssignmentDto,
} from '../../../contracts/index.ts'

const PREFIX = 'assignments'
interface Option {
  readonly value: string
  readonly label: string
}
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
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
  const [vehicle, driver, baseUser] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListVehicles, {})).map((d) => ({ value: d.id, label: d.plate || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListDrivers, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
    ),
    readable(() => ctx.queries.ask(ListAssignmentLinkChoices, { source: 'baseUser' })),
  ])
  return {
    vehicleId: vehicle,
    driverId: driver,
    driverUserId: baseUser,
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: AssignmentDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Araç'), listed: true, text: (d) => labelOf(o.vehicleId, d.vehicleId) },
  { label: __('Sürücü'), listed: true, text: (d) => labelOf(o.driverId, d.driverId) },
  { label: __('Sürücünün kullanıcısı'), listed: true, text: (d) => labelOf(o.driverUserId, d.driverUserId) },
  { label: __('Başlangıç'), listed: true, text: (d) => dmy(d.startsOn) },
  { label: __('Başlangıç km'), listed: true, digits: 0, text: (d) => String(d.startKm ?? '') },
  { label: __('Bitiş'), listed: true, text: (d) => dmy(d.endsOn) },
  { label: __('Bitiş km'), listed: false, digits: 0, text: (d) => String(d.endKm ?? '') },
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
const recordRows = (columns: readonly Column[], records: readonly AssignmentDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportAssignments, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
