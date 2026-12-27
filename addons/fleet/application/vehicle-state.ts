/** Aracın kayıtlardan hesaplanan durumu: sürücüsü, km göstergesi ve ortalama tüketimi. */
import { ConflictError, ValidationError, __ } from '@atlas/kernel'
import { localDate, type HandlerContext } from '@atlas/sdk'
import { intervals, per100Km, type Interval } from '../domain/consumption.ts'
import { chain, type Reading } from '../domain/odometer.ts'
import type { AssignmentRow } from './assignment.ts'
import type { FuelLogRow } from './fuel-log.ts'
import type { OdometerLogRow } from './odometer-log.ts'
import type { FleetTables } from './tables.ts'
import { visibleVehicle, type VehicleRow } from './vehicle.ts'

export const invalid = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])
export const refuseFuture = (ctx: HandlerContext, path: string, date: string): void => {
  if (date > localDate(ctx.now())) throw invalid(path, 'ileri bir tarih olamaz')
}

/** Kaydın aracını kilitler. Sürücü yalnızca kendisine atanmış araca kayıt girer; satılmış araca yeni kayıt girilmez. */
export async function requireVehicle(t: FleetTables, ctx: HandlerContext, id: string, before?: { readonly vehicle_id: string }): Promise<VehicleRow> {
  if (before && before.vehicle_id !== id) throw invalid('vehicleId', __('kaydın aracı değiştirilemez; kaydı silip doğru araçla açın'))
  const vehicle = await t.vehicles.lockForUpdate({ id })
  if (!vehicle || !(await visibleVehicle(ctx))(vehicle)) throw invalid('vehicleId', __('kayıt bulunamadı'))
  if (!before && vehicle.status === 'sold') throw invalid('vehicleId', __('araç satılmış'))
  return vehicle
}

// --- Sürücü

const byStart = (a: AssignmentRow, b: AssignmentRow) => b.starts_on.localeCompare(a.starts_on) || b.created_at.localeCompare(a.created_at)
/** Aracın atamaları, en yeni önce */
export const assignmentsOf = async (t: FleetTables, vehicleId: string): Promise<AssignmentRow[]> => (await t.assignments.find({ vehicle_id: vehicleId })).sort(byStart)

/** O gün aracı kullanan; devir gününde yeni sürücü */
export async function driverAt(t: FleetTables, vehicleId: string, date: string): Promise<Pick<AssignmentRow, 'driver_id' | 'driver_user_id'> | undefined> {
  return (await assignmentsOf(t, vehicleId)).find((a) => a.starts_on <= date && (!a.ends_on || a.ends_on >= date))
}

/** Araçtaki ve açık yasal takip kayıtlarındaki sürücüyü bugünkü atamaya getirir. */
export async function syncDriver(t: FleetTables, ctx: HandlerContext, vehicleId: string): Promise<void> {
  const today = localDate(ctx.now())
  const now = (await assignmentsOf(t, vehicleId)).find((a) => a.starts_on <= today && (!a.ends_on || a.ends_on > today))
  const vehicle = await t.vehicles.findOne({ id: vehicleId })
  const next = { driver_id: now?.driver_id ?? null, driver_user_id: now?.driver_user_id ?? null }
  if (!vehicle || (vehicle.driver_id === next.driver_id && vehicle.driver_user_id === next.driver_user_id)) return
  await t.vehicles.update({ id: vehicleId }, next)
  await t.compliances.update({ vehicle_id: vehicleId }, { driver_user_id: next.driver_user_id })
}

// --- Km

const toReading = (r: OdometerLogRow): Reading => ({ id: r.id, readOn: r.read_on, value: r.value, replaced: r.replaced === 1, createdAt: r.created_at })
export type ReadingSource = 'fuel' | 'service' | 'assignment'

/** Okuma zincire uyuyor mu? Kayıt yazılmadan önce sorulur (iş kuralı 1). `match` düzeltilen okumadır. */
export async function assertReading(
  t: FleetTables,
  ctx: HandlerContext,
  path: string,
  vehicleId: string,
  next: { readonly readOn: string; readonly value: number; readonly replaced?: boolean },
  match: (row: OdometerLogRow) => boolean = () => false
): Promise<void> {
  const rows = await t.odometerLogs.find({ vehicle_id: vehicleId })
  const old = rows.find(match)
  const result = chain([
    ...rows.filter((r) => r !== old).map(toReading),
    { id: 'yeni', readOn: next.readOn, value: next.value, replaced: next.replaced === true, createdAt: old?.created_at ?? ctx.now().toISOString() },
  ])
  if (!result.ok) throw invalid(path, result.message)
}

/** Yakıt, servis ya da atamanın km okumasını yazar, düzeltir; değer boşsa siler. */
export async function writeReading(
  t: FleetTables,
  ctx: HandlerContext,
  o: { readonly vehicleId: string; readonly source: ReadingSource; readonly sourceId: string; readonly readOn: string; readonly value: number | null; readonly driverUserId: string | null }
): Promise<void> {
  const old = await t.odometerLogs.findOne({ source_id: o.sourceId })
  const now = ctx.now().toISOString()
  const values = { read_on: o.readOn, driver_user_id: o.driverUserId, updated_at: now }
  if (o.value === null) {
    if (old) await t.odometerLogs.delete({ id: old.id })
  } else if (old) await t.odometerLogs.update({ id: old.id }, { ...values, value: o.value })
  else
    await t.odometerLogs.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      vehicle_id: o.vehicleId,
      ...values,
      value: o.value,
      replaced: 0,
      total_km: null,
      source: o.source,
      source_id: o.sourceId,
      note: '',
      version: 1,
      created_at: now,
    })
  await refreshVehicle(t, o.vehicleId)
}

/** Toplam km'leri, aracın göstergesini ve dolumların tüketimini yeniden hesaplar; yalnızca değişen satır yazılır. */
export async function refreshVehicle(t: FleetTables, vehicleId: string): Promise<void> {
  const rows = await t.odometerLogs.find({ vehicle_id: vehicleId })
  const result = chain(rows.map(toReading))
  if (!result.ok) throw new ConflictError(__('Bu değişiklik km sırasını bozuyor: {message}.', { message: result.message }))
  for (const r of rows) {
    const total = result.totals.get(r.id)!
    if (r.total_km !== total) await t.odometerLogs.update({ id: r.id }, { total_km: total })
  }
  const vehicle = await t.vehicles.findOne({ id: vehicleId })
  const next = { odometer: result.last?.value ?? null, total_km: result.last ? result.totals.get(result.last.id)! : null }
  if (vehicle && (vehicle.odometer !== next.odometer || vehicle.total_km !== next.total_km)) await t.vehicles.update({ id: vehicleId }, next)
  const { fuel, closed } = await fuelIntervals(t, vehicleId)
  const consumption = new Map(closed.map((i) => [i.id, per100Km(i.liters, i.km)]))
  for (const f of fuel) {
    const value = consumption.get(f.id) ?? null
    if (f.consumption !== value) await t.fuelLogs.update({ id: f.id }, { consumption: value })
  }
}

/** Aracın dolumları ve tam dolumlar arasındaki aralıkları, eskiden yeniye */
export async function fuelIntervals(t: FleetTables, vehicleId: string): Promise<{ fuel: FuelLogRow[]; closed: Interval[] }> {
  const [fuel, readings] = await Promise.all([t.fuelLogs.find({ vehicle_id: vehicleId }), t.odometerLogs.find({ vehicle_id: vehicleId, source: 'fuel' })])
  const km = new Map(readings.map((r) => [r.source_id, r.total_km]))
  return { fuel, closed: intervals(fuel.map((f) => ({ id: f.id, date: f.fueled_on, liters: f.liters, full: f.full_tank === 1, totalKm: km.get(f.id) ?? null }))) }
}
