/** Filo · Araçlar: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportVehicles,
  ListVehicleModels,
  ListDrivers,
  ListVehicleLinkChoices,
  VehicleMachine,
  VehicleFuelTypeOptions,
  VehicleUsageOptions,
  VehicleOwnershipOptions,
  type VehicleDto,
} from '../../../contracts/index.ts'
import { outsideLabels } from '../outside.ts'

const PREFIX = 'vehicles'
interface Option {
  readonly value: string
  readonly label: string
}
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? 'Listede olmayan kayıt') : ''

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
  const [vehicleModel, baseUser, driver] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListVehicleModels, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
    ),
    readable(() => ctx.queries.ask(ListVehicleLinkChoices, { source: 'baseUser' })),
    readable(async () =>
      (await ctx.queries.ask(ListDrivers, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
    ),
  ])
  return {
    lessorId: await outsideLabels(ctx, 'partner'),
    assetId: await outsideLabels(ctx, 'asset'),
    departmentId: await outsideLabels(ctx, 'department'),
    modelId: vehicleModel,
    fuelType: VehicleFuelTypeOptions,
    usage: VehicleUsageOptions,
    ownership: VehicleOwnershipOptions,
    managerId: baseUser,
    driverId: driver,
    driverUserId: baseUser,
    status: VehicleMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: VehicleDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: 'Plaka', listed: true, text: (d) => d.plate },
  { label: 'Marka ve model', listed: true, text: (d) => labelOf(o.modelId, d.modelId) },
  { label: 'Model yılı', listed: true, digits: 0, text: (d) => String(d.year ?? '') },
  { label: 'Yakıt türü', listed: true, text: (d) => labelOf(o.fuelType, d.fuelType) },
  { label: 'Kullanım amacı', listed: true, text: (d) => labelOf(o.usage, d.usage) },
  { label: 'Şasi no', listed: true, text: (d) => d.vin },
  { label: 'Motor no', listed: false, text: (d) => d.engineNo },
  { label: 'Ruhsat seri no', listed: false, text: (d) => d.registrationNo },
  { label: 'Tescil tarihi', listed: false, text: (d) => dmy(d.registeredOn) },
  { label: 'Mülkiyet', listed: false, text: (d) => labelOf(o.ownership, d.ownership) },
  { label: 'Kiralayan cari', listed: false, text: (d) => labelOf(o.lessorId, d.lessorId) },
  { label: 'Sözleşme başlangıcı', listed: false, text: (d) => dmy(d.contractStart) },
  { label: 'Sözleşme bitişi', listed: false, text: (d) => dmy(d.contractEnd) },
  { label: 'Aylık kira (TL)', listed: false, digits: 2, text: (d) => d.monthlyRent ?? '' },
  { label: 'Sabit kıymet', listed: false, text: (d) => labelOf(o.assetId, d.assetId) },
  { label: 'Departman', listed: false, text: (d) => labelOf(o.departmentId, d.departmentId) },
  { label: 'Filo sorumlusu', listed: false, text: (d) => labelOf(o.managerId, d.managerId) },
  { label: 'Sürücü', listed: false, text: (d) => labelOf(o.driverId, d.driverId) },
  { label: 'Sürücünün kullanıcısı', listed: false, text: (d) => labelOf(o.driverUserId, d.driverUserId) },
  { label: 'Km göstergesi', listed: false, digits: 0, text: (d) => String(d.odometer ?? '') },
  { label: 'Toplam km', listed: false, digits: 0, text: (d) => String(d.totalKm ?? '') },
  { label: 'Satış tarihi', listed: false, text: (d) => dmy(d.soldOn) },
  { label: 'Notlar', listed: false, text: (d) => d.notes },
  { label: 'Durum', listed: true, text: (d) => labelOf(o.status, d.status) },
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
const recordRows = (columns: readonly Column[], records: readonly VehicleDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportVehicles, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
