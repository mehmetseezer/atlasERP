/** Filo kayıtlarının iş kuralları (Modül Kitapçığı fleet, iş kuralları 1-3, 7); her kural kaydın transaction'ında çalışır. */
import { AuthorizationError, ConflictError, __, sourceText, translated } from '@atlas/kernel'
import { compareDecimals, type HandlerContext } from '@atlas/sdk'
import type { AssignmentInput, ComplianceInput, DriverInput, FuelLogInput, IncidentInput, OdometerLogInput, OutsideSource, ServiceInput, VehicleInput } from '../contracts/index.ts'
import { defaultValidTo } from '../domain/compliance.ts'
import { average, isAbnormal } from '../domain/consumption.ts'
import { addMonths, dmy } from '../domain/dates.ts'
import type { AssignmentRow } from './assignment.ts'
import type { ComplianceRow } from './compliance.ts'
import type { FleetDeps } from './deps.ts'
import type { DriverRow } from './driver.ts'
import type { FuelLogRow } from './fuel-log.ts'
import type { IncidentRow } from './incident.ts'
import type { OdometerLogRow } from './odometer-log.ts'
import type { RecordRules } from './rules.ts'
import type { ServiceRow } from './service.ts'
import { loadSettings } from './settings.ts'
import { assertReading, assignmentsOf, driverAt, fuelIntervals, invalid, refreshVehicle, refuseFuture, requireVehicle, syncDriver, writeReading } from './vehicle-state.ts'
import type { VehicleRow } from './vehicle.ts'

/** Başka modülün kaydı var mı? Değişmeyen bağlantı sorulmaz; o modül sonradan kaldırılmış olabilir. */
async function checkOutside({ s }: FleetDeps, source: OutsideSource, path: string, value: string | undefined, old: string | undefined): Promise<void> {
  if (!value || value === old) return
  const load = s.choices(source)
  if (!load) throw invalid(path, __('ilgili modül kurulu değil'))
  const options = await load().catch((error: unknown) => {
    if (error instanceof AuthorizationError) throw invalid(path, __('bu kayıtları görme izniniz yok'))
    throw error
  })
  if (!options.some((o) => o.value === value)) throw invalid(path, __('kayıt bulunamadı'))
}

/** Faturası açılmış kaydın tutarı faturayla birlikte değişir; önce finanstaki taslak silinir ya da fatura iptal edilir. */
async function requireUnbilled({ s }: FleetDeps, billId: string): Promise<void> {
  if (billId && (await s.bills()?.exists(billId))) throw new ConflictError(__('Kaydın satıcı faturası var. Önce faturayı finansta silin ya da iptal edin.'))
}

export const vehicleRules = (deps: FleetDeps): RecordRules<VehicleInput, VehicleRow> => ({
  async write(input, _ctx, before) {
    if (input.contractStart && input.contractEnd && input.contractEnd < input.contractStart) throw invalid('contractEnd', __('başlangıçtan önce olamaz'))
    await checkOutside(deps, 'partner', 'lessorId', input.lessorId, before?.lessor_id)
    await checkOutside(deps, 'asset', 'assetId', input.assetId, before?.asset_id)
    await checkOutside(deps, 'department', 'departmentId', input.departmentId, before?.department_id)
    return {}
  },
})
/** "Satıldı işaretle": sürücüsü olan araç satılmaz. */
export const assertSellable = ({ t }: FleetDeps) => async (ctx: HandlerContext, vehicle: VehicleRow, { sold_on: soldOn }: Partial<VehicleRow>): Promise<void> => {
  if (soldOn) refuseFuture(ctx, 'soldOn', soldOn)
  const open = (await assignmentsOf(t, vehicle.id)).find((a) => !a.ends_on || (soldOn && a.ends_on > soldOn))
  if (open) throw new ConflictError(__('Aracın süren sürücü ataması var; önce atamayı bitirin.'))
}

export const driverRules = (deps: FleetDeps): RecordRules<DriverInput, DriverRow> => {
  const { t } = deps
  return {
    async write(input, _ctx, before) {
      await checkOutside(deps, 'employee', 'employeeId', input.employeeId, before?.employee_id)
      const same = input.userId ? (await t.drivers.find({ user_id: input.userId })).find((d) => d.id !== before?.id) : undefined
      if (same) throw invalid('userId', __('bu kullanıcı {name} sürücüsüne bağlı', { name: same.name }))
      if (before && input.active === false && (await t.vehicles.count({ driver_id: before.id }))) throw invalid('active', __('araca atanmış sürücü kapatılamaz; önce atamayı bitirin'))
      return {}
    },
    async saved(row, _ctx, before) {
      if (!before || before.user_id === row.user_id) return {}
      const user = { driver_user_id: row.user_id }
      for (const table of [t.vehicles, t.assignments, t.fuelLogs, t.incidents]) await table.update({ driver_id: row.id }, user)
      for (const v of await t.vehicles.find({ driver_id: row.id })) await t.compliances.update({ vehicle_id: v.id }, user)
      // Bu kayıtlarda sürücü yazmaz; bir kullanıcı tek sürücüye bağlı olduğundan eski kullanıcıdan bulunur.
      if (before.user_id) for (const table of [t.odometerLogs, t.services]) await table.update({ driver_user_id: before.user_id }, user)
      return {}
    },
  }
}

export const assignmentRules = ({ t }: FleetDeps): RecordRules<AssignmentInput, AssignmentRow> => {
  const end = (id: string) => `${id}:end`
  return {
    async write(input, ctx, before) {
      await requireVehicle(t, ctx, input.vehicleId, before)
      const driver = (await t.drivers.findOne({ id: input.driverId }))!
      if (before && before.driver_id !== input.driverId) throw invalid('driverId', __('atamanın sürücüsü değiştirilemez; yeni atama açın'))
      if (!before && driver.active !== 1) throw invalid('driverId', __('sürücü etkin değil'))
      if (!before && driver.license_valid_to && driver.license_valid_to < input.startsOn) throw invalid('driverId', __('ehliyetinin süresi {license_valid_to} tarihinde dolmuş', { license_valid_to: dmy(driver.license_valid_to) }))
      refuseFuture(ctx, 'startsOn', input.startsOn)
      if (input.endsOn && input.endsOn < input.startsOn) throw invalid('endsOn', __('başlangıçtan önce olamaz'))
      if (input.endKm !== undefined) {
        if (!input.endsOn) throw invalid('endsOn', __('bitiş km girilince zorunlu'))
        refuseFuture(ctx, 'endsOn', input.endsOn)
        if (input.endKm < input.startKm) throw invalid('endKm', __('başlangıç km\'sinden küçük olamaz'))
      }
      const all = await assignmentsOf(t, input.vehicleId)
      if (before && all[0]?.id !== before.id) throw new ConflictError(__('Yalnızca aracın son ataması düzenlenebilir.'))
      const previous = before ? all[1] : all[0]
      if (previous && input.startsOn < (previous.ends_on ?? previous.starts_on)) throw invalid('startsOn', __('araç o tarihte başka sürücüde ({starts_on} ataması)', { starts_on: dmy(previous.starts_on) }))
      await assertReading(t, ctx, 'startKm', input.vehicleId, { readOn: input.startsOn, value: input.startKm }, (r) => r.source_id === before?.id)
      if (input.endKm !== undefined) await assertReading(t, ctx, 'endKm', input.vehicleId, { readOn: input.endsOn!, value: input.endKm }, (r) => !!before && r.source_id === end(before.id))
      return { driver_user_id: driver.user_id }
    },
    async saved(row, ctx, before) {
      // Yeni atama, süren atamayı devir günü ve km'siyle kapatır (iş kuralı 7).
      const previous = before ? undefined : (await assignmentsOf(t, row.vehicle_id)).find((a) => a.id !== row.id)
      if (previous && !previous.ends_on) await t.assignments.update({ id: previous.id }, { ends_on: row.starts_on, end_km: row.start_km, updated_at: row.updated_at })
      const reading = { vehicleId: row.vehicle_id, source: 'assignment', driverUserId: row.driver_user_id } as const
      await writeReading(t, ctx, { ...reading, sourceId: row.id, readOn: row.starts_on, value: row.start_km })
      await writeReading(t, ctx, { ...reading, sourceId: end(row.id), readOn: row.ends_on ?? row.starts_on, value: row.end_km })
      await syncDriver(t, ctx, row.vehicle_id)
      return {}
    },
    async remove(row) {
      if ((await assignmentsOf(t, row.vehicle_id))[0]?.id !== row.id) throw new ConflictError(__('Yalnızca aracın son ataması silinebilir.'))
    },
    async removed(row, ctx) {
      for (const source of [row.id, end(row.id)]) await t.odometerLogs.delete({ source_id: source })
      await refreshVehicle(t, row.vehicle_id)
      await syncDriver(t, ctx, row.vehicle_id)
    },
  }
}

const SOURCE_LABEL: Readonly<Record<string, string>> = translated({ fuel: 'yakıt', service: 'servis', assignment: 'sürücü ataması' })
export const odometerRules = ({ t }: FleetDeps): RecordRules<OdometerLogInput, OdometerLogRow> => {
  const requireManual = (row: OdometerLogRow) => {
    if (row.source !== 'manual') throw new ConflictError(__('Bu okuma bir {source} kaydından geliyor; oradan düzeltin.', { source: SOURCE_LABEL[row.source ?? ''] ?? '' }))
  }
  return {
    async write(input, ctx, before) {
      if (before) requireManual(before)
      await requireVehicle(t, ctx, input.vehicleId, before)
      refuseFuture(ctx, 'readOn', input.readOn)
      await assertReading(t, ctx, 'value', input.vehicleId, { ...input, replaced: input.replaced === true }, (r) => r.id === before?.id)
      return { driver_user_id: (await driverAt(t, input.vehicleId, input.readOn))?.driver_user_id ?? null }
    },
    async saved(row) {
      await refreshVehicle(t, row.vehicle_id)
      return { total_km: (await t.odometerLogs.findOne({ id: row.id }))!.total_km }
    },
    remove: async (row) => requireManual(row),
    removed: (row) => refreshVehicle(t, row.vehicle_id),
  }
}

export const fuelRules = (deps: FleetDeps): RecordRules<FuelLogInput, FuelLogRow> => {
  const { t } = deps
  /** Ortalamanın çok üstünde tüketim, aracın sorumlusuna bildirilir. */
  async function warnAbnormal(row: FuelLogRow, ctx: HandlerContext): Promise<void> {
    const { closed } = await fuelIntervals(t, row.vehicle_id)
    const at = closed.findIndex((i) => i.id === row.id)
    const before = average(closed.slice(0, Math.max(at, 0)))
    if (at < 0 || !row.consumption || !isAbnormal(row.consumption, before, (await loadSettings(t.settings)).consumptionTolerance)) return
    const vehicle = (await t.vehicles.findOne({ id: row.vehicle_id }))!
    if (vehicle.manager_id)
      await ctx.notifications.notify([vehicle.manager_id], {
        kind: 'fleet.fuel-abnormal',
        title: sourceText('Anormal yakıt tüketimi'),
        body: sourceText('{plate}: {replace} / 100 km, önceki ortalama {replace2}', { plate: vehicle.plate, replace: row.consumption.replace('.', ','), replace2: before!.replace('.', ',') }),
        link: `/fleet/fuel-logs/${row.id}`,
        resource: { type: 'fleet.fuel-log', id: row.id },
      })
  }
  return {
    async write(input, ctx, before) {
      await requireVehicle(t, ctx, input.vehicleId, before)
      refuseFuture(ctx, 'fueledOn', input.fueledOn)
      if (before && (before.fueled_on !== input.fueledOn || compareDecimals(before.amount, input.amount) !== 0 || before.vendor_id !== (input.vendorId ?? ''))) await requireUnbilled(deps, before.bill_id)
      if (input.fullTank === false && (await loadSettings(t.settings)).requireFullTank) throw invalid('fullTank', __('filo ayarlarında yalnızca tam dolum kabul ediliyor'))
      await checkOutside(deps, 'partner', 'vendorId', input.vendorId, before?.vendor_id)
      if (input.odometer !== undefined) await assertReading(t, ctx, 'odometer', input.vehicleId, { readOn: input.fueledOn, value: input.odometer }, (r) => !!before && r.source_id === before.id)
      const driver = await driverAt(t, input.vehicleId, input.fueledOn)
      return { driver_id: driver?.driver_id ?? null, driver_user_id: driver?.driver_user_id ?? null }
    },
    async saved(row, ctx, before) {
      await writeReading(t, ctx, { vehicleId: row.vehicle_id, source: 'fuel', sourceId: row.id, readOn: row.fueled_on, value: row.odometer, driverUserId: row.driver_user_id })
      const { consumption } = (await t.fuelLogs.findOne({ id: row.id }))!
      if (!before) await warnAbnormal({ ...row, consumption }, ctx)
      return { consumption }
    },
    async remove(row, ctx) {
      await requireUnbilled(deps, row.bill_id)
      // Ekstreden gelen kaydın satırı yeniden bekleyenlere döner.
      await t.cardLines.update({ fuel_log_id: row.id }, { fuel_log_id: null, status: 'pending', problem: 'yakıt kaydı silindi', updated_at: ctx.now().toISOString() })
    },
    async removed(row) {
      await t.odometerLogs.delete({ source_id: row.id })
      await refreshVehicle(t, row.vehicle_id)
    },
  }
}

export const serviceRules = (deps: FleetDeps): RecordRules<ServiceInput, ServiceRow> => {
  const { t } = deps
  return {
    async write(input, ctx, before) {
      await requireVehicle(t, ctx, input.vehicleId, before)
      refuseFuture(ctx, 'doneOn', input.doneOn)
      if (before && (before.done_on !== input.doneOn || compareDecimals(before.cost ?? '0', input.cost ?? '0') !== 0 || before.vendor_id !== (input.vendorId ?? ''))) await requireUnbilled(deps, before.bill_id)
      const type = (await t.serviceTypes.findOne({ id: input.typeId }))!
      if (type.active !== 1 && before?.type_id !== type.id) throw invalid('typeId', __('etkin değil'))
      if (input.nextDueOn && input.nextDueOn <= input.doneOn) throw invalid('nextDueOn', __('servis tarihinden sonra olmalı'))
      await checkOutside(deps, 'partner', 'vendorId', input.vendorId, before?.vendor_id)
      if (input.odometer !== undefined) await assertReading(t, ctx, 'odometer', input.vehicleId, { readOn: input.doneOn, value: input.odometer }, (r) => !!before && r.source_id === before.id)
      const next = input.nextDueOn ?? (!before && type.interval_months ? addMonths(input.doneOn, type.interval_months) : null)
      const same = before && before.next_due_on === next && before.next_due_km === (input.nextDueKm ?? null)
      return { driver_user_id: (await driverAt(t, input.vehicleId, input.doneOn))?.driver_user_id ?? null, next_due_on: next, reminded_on: same ? before.reminded_on : null }
    },
    async saved(row, ctx, before) {
      await writeReading(t, ctx, { vehicleId: row.vehicle_id, source: 'service', sourceId: row.id, readOn: row.done_on, value: row.odometer, driverUserId: row.driver_user_id })
      if (before || row.next_due_km !== null || row.odometer === null) return {}
      // Eşik toplam km'dir: gösterge değişse de kaymaz.
      const [type, reading] = await Promise.all([t.serviceTypes.findOne({ id: row.type_id }), t.odometerLogs.findOne({ source_id: row.id })])
      if (!type?.interval_km) return {}
      const next = { next_due_km: reading!.total_km! + type.interval_km }
      await t.services.update({ id: row.id }, next)
      return next
    },
    remove: (row) => requireUnbilled(deps, row.bill_id),
    async removed(row) {
      await t.odometerLogs.delete({ source_id: row.id })
      await refreshVehicle(t, row.vehicle_id)
    },
  }
}

export const complianceRules = ({ t }: FleetDeps): RecordRules<ComplianceInput, ComplianceRow> => ({
  async write(input, ctx, before) {
    const vehicle = await requireVehicle(t, ctx, input.vehicleId, before)
    const model = (await t.vehicleModels.findOne({ id: vehicle.model_id }))!
    const validTo = input.validTo ?? defaultValidTo(input.type, input.validFrom, { usage: vehicle.usage, body: model.body, registeredOn: vehicle.registered_on })
    if (!validTo) throw invalid('validTo', __('MTV taksitinin son ödeme günü zorunlu'))
    if (validTo < input.validFrom) throw invalid('validTo', __('başlangıçtan önce olamaz'))
    if (input.paidOn) refuseFuture(ctx, 'paidOn', input.paidOn)
    return { driver_user_id: vehicle.driver_user_id, valid_to: validTo, reminded_days: before?.valid_to === validTo ? before.reminded_days : null }
  },
})

export const incidentRules = ({ t }: FleetDeps): RecordRules<IncidentInput, IncidentRow> => ({
  async write(input, ctx, before) {
    await requireVehicle(t, ctx, input.vehicleId, before)
    refuseFuture(ctx, 'occurredOn', input.occurredOn)
    // Sürücü seçilmediyse o gün aracı kullanan yazılır.
    const driver = input.driverId ? await t.drivers.findOne({ id: input.driverId }) : undefined
    const found = driver ? { driver_id: driver.id, driver_user_id: driver.user_id } : await driverAt(t, input.vehicleId, input.occurredOn)
    if (input.chargedToDriver && !found) throw invalid('driverId', __('sürücüye yansıtılacak kayıtta zorunlu'))
    if (input.chargedToDriver && !input.amount) throw invalid('amount', __('sürücüye yansıtılacak kayıtta zorunlu'))
    return { driver_id: found?.driver_id ?? null, driver_user_id: found?.driver_user_id ?? null }
  },
})
