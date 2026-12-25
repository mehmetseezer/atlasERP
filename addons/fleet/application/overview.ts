/** Çalışma alanının özeti; her bölüm kullanıcının izinlerine ve görebildiği araçlara göre dolar. */
import { localDate, sumDecimals, type QueryHandlerRegistration } from '@atlas/sdk'
import { ComplianceTypeOptions, GetFleetOverview, type FleetOverviewDto } from '../contracts/index.ts'
import { parseReminderDays } from '../domain/compliance.ts'
import { dueServices, trackedCompliance } from './attention.ts'
import { visibleCompliance } from './compliance.ts'
import type { FleetDeps } from './deps.ts'
import { visibleFuelLog } from './fuel-log.ts'
import { visibleService } from './service.ts'
import { loadSettings } from './settings.ts'
import { visibleVehicle } from './vehicle.ts'

export function overviewQueryHandlers({ t }: FleetDeps) {
  const overview: QueryHandlerRegistration<Record<string, never>, FleetOverviewDto> = {
    query: GetFleetOverview,
    access: { permission: 'fleet.workspace.read' },
    async handle(_input, ctx) {
      const today = localDate(ctx.now())
      const settings = await loadSettings(t.settings)
      const when = async <T>(permission: string, load: () => Promise<T>) => ((await ctx.can(permission)) ? await load() : null)
      const vehicles = await when('fleet.vehicle.read', async () => {
        const rows = (await t.vehicles.find()).filter(await visibleVehicle(ctx))
        const count = (status: string) => rows.filter((v) => v.status === status).length
        return { active: count('active'), inService: count('in_service') }
      })
      const compliance = await when('fleet.compliance.read', async () => {
        const visible = await visibleCompliance(ctx)
        const horizon = Math.max(0, ...(parseReminderDays(settings.reminderDays) ?? []))
        return (await trackedCompliance(t, today))
          .filter((c) => c.daysLeft <= horizon && visible(c.row))
          .map((c) => ({ id: c.row.id, vehicleId: c.vehicle.id, plate: c.vehicle.plate, label: ComplianceTypeOptions.find((o) => o.value === c.row.type)!.label, date: c.validTo, daysLeft: c.daysLeft, kmLeft: null }))
      })
      const services = await when('fleet.service.read', async () => {
        const visible = await visibleService(ctx)
        const types = new Map((await t.serviceTypes.find()).map((x) => [x.id, x.name]))
        return (await dueServices(t, today, { km: settings.serviceLeadKm, days: settings.serviceLeadDays }))
          .filter((d) => visible(d.row))
          .map((d) => ({ id: d.row.id, vehicleId: d.vehicle.id, plate: d.vehicle.plate, label: types.get(d.row.type_id) ?? '', date: d.row.next_due_on, daysLeft: d.daysLeft, kmLeft: d.kmLeft }))
      })
      const fuelThisMonth = await when('fleet.fuel-log.read', async () => {
        const rows = await t.fuelLogs.select({ where: { fueled_on: { from: `${today.slice(0, 7)}-01` } } })
        return sumDecimals(rows.filter(await visibleFuelLog(ctx)).map((f) => f.amount))
      })
      const pendingCardLines = await when('fleet.card-line.read', () => t.cardLines.count({ status: 'pending' }))
      return { vehicles, compliance, services, fuelThisMonth, pendingCardLines }
    },
  }
  return [overview]
}
