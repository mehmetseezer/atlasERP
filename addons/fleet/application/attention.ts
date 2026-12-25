/** Dikkat isteyen kayıtlar: süresi yaklaşan yasal takipler ve zamanı gelen servisler; iş ve çalışma alanı ortak kullanır. */
import { current } from '../domain/compliance.ts'
import { daysBetween } from '../domain/dates.ts'
import type { ComplianceRow } from './compliance.ts'
import type { ServiceRow } from './service.ts'
import type { FleetTables } from './tables.ts'
import type { VehicleRow } from './vehicle.ts'

export interface TrackedCompliance {
  readonly row: ComplianceRow
  readonly vehicle: VehicleRow
  readonly validTo: string
  readonly daysLeft: number
}
/** Satılmamış araçların güncel yasal takip kayıtları, bitişi en yakın olan önce */
export async function trackedCompliance(t: FleetTables, today: string): Promise<TrackedCompliance[]> {
  const [vehicles, rows] = await Promise.all([t.vehicles.find(), t.compliances.find()])
  const kept = new Map(vehicles.filter((v) => v.status !== 'sold').map((v) => [v.id, v]))
  return current(rows.map((row) => ({ row, vehicleId: row.vehicle_id, type: row.type, validTo: row.valid_to, paidOn: row.paid_on }))).flatMap(({ row, validTo }) => {
    const vehicle = kept.get(row.vehicle_id)
    return vehicle ? [{ row, vehicle, validTo, daysLeft: daysBetween(today, validTo) }] : []
  })
}

export interface DueService {
  readonly row: ServiceRow
  readonly vehicle: VehicleRow
  readonly daysLeft: number | null
  readonly kmLeft: number | null
}
/** Zamanı gelen servisler. Aynı türde yapılan yeni servis eskisinin yerine geçer. */
export async function dueServices(t: FleetTables, today: string, lead: { readonly km: number; readonly days: number }): Promise<DueService[]> {
  const [vehicles, rows] = await Promise.all([t.vehicles.find(), t.services.find({}, { orderBy: [['done_on', 'desc'], ['created_at', 'desc']] })])
  const kept = new Map(vehicles.filter((v) => v.status !== 'sold').map((v) => [v.id, v]))
  const seen = new Set<string>()
  return rows.flatMap((row) => {
    const key = `${row.vehicle_id}:${row.type_id}`
    const vehicle = kept.get(row.vehicle_id)
    if (!vehicle || seen.has(key)) return []
    seen.add(key)
    const daysLeft = row.next_due_on ? daysBetween(today, row.next_due_on) : null
    const kmLeft = row.next_due_km === null || vehicle.total_km === null ? null : row.next_due_km - vehicle.total_km
    const due = (daysLeft !== null && daysLeft <= lead.days) || (kmLeft !== null && kmLeft <= lead.km)
    return due ? [{ row, vehicle, daysLeft, kmLeft }] : []
  })
}
