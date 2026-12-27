/**
 * Filonun günlük işi (06.30, ATLAS_FLEET_DAILY_CRON): süresi dolan atamalar, MTV taksitleri, yasal takip ve servis
 * hatırlatmaları (iş kuralı 3, Bildirimler). Aynı gün ikinci kez çalışırsa yeniden bildirim gitmez.
 */
import { __, sourceText } from '@atlas/kernel'
import { defineJob, localDate, type CommandHandlerRegistration, type HandlerContext, type JobRegistration, type ScheduleRegistration } from '@atlas/sdk'
import { ComplianceExpiringV1, ComplianceTypeOptions, RunFleetDaily, type ComplianceType, type DailyRunDto } from '../contracts/index.ts'
import { dueReminder, mtvInstallment, parseReminderDays } from '../domain/compliance.ts'
import { dueServices, trackedCompliance } from './attention.ts'
import { ComplianceSequence } from './compliance.ts'
import type { FleetDeps } from './deps.ts'
import { loadSettings } from './settings.ts'
import type { FleetTables } from './tables.ts'
import { syncDriver } from './vehicle-state.ts'

/** Bildirim metni saklanır; biçimi kullanıcıya göre değişmez. */
const dmy = (date: string) => date.split('-').reverse().join('.')

const Job = defineJob<void>('fleet.daily')
const people = (...ids: Array<string | null>) => [...new Set(ids.filter((id): id is string => !!id))]

/** Öz mal araçların bu ayki MTV taksiti; tutarı ve ödemesi elle girilir. */
async function openInstallments(t: FleetTables, ctx: HandlerContext, today: string): Promise<number> {
  const due = mtvInstallment(today)
  if (!due) return 0
  let opened = 0
  for (const v of await t.vehicles.find({ ownership: 'owned' })) {
    if (v.status === 'sold') continue
    if ((await t.compliances.find({ vehicle_id: v.id, type: 'mtv' })).some((c) => c.valid_to && c.valid_to >= due.from && c.valid_to <= due.due)) continue
    const now = ctx.now().toISOString()
    await t.compliances.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      number: await ctx.sequences.next(ComplianceSequence.code),
      vehicle_id: v.id,
      driver_user_id: v.driver_user_id,
      type: 'mtv',
      valid_from: due.from,
      valid_to: due.due,
      policy_no: '',
      insurer: '',
      amount: null,
      paid_on: null,
      reminded_days: null,
      notes: due.label,
      version: 1,
      created_at: now,
      updated_at: now,
    })
    opened++
  }
  return opened
}

async function remindCompliance(t: FleetTables, ctx: HandlerContext, today: string, days: readonly number[]): Promise<number> {
  let sent = 0
  for (const { row, vehicle, validTo, daysLeft } of await trackedCompliance(t, today)) {
    const threshold = dueReminder(validTo, today, days, row.reminded_days)
    if (threshold === undefined) continue
    await t.compliances.update({ id: row.id }, { reminded_days: threshold })
    ctx.publish(ComplianceExpiringV1, { complianceId: row.id, vehicleId: vehicle.id, type: row.type as ComplianceType, validTo, daysLeft }, { aggregateId: row.id })
    const label = ComplianceTypeOptions.find((o) => o.value === row.type)!.label
    const to = people(vehicle.manager_id, vehicle.driver_user_id)
    if (to.length)
      await ctx.notifications.notify(to, {
        kind: 'fleet.compliance-expiring',
        title: `${vehicle.plate}: ${label} ${daysLeft === 0 ? sourceText('bugün bitiyor') : sourceText('için {daysLeft} gün kaldı', { daysLeft })}`,
        body: `${row.type === 'mtv' ? sourceText('Son ödeme') : sourceText('Bitiş')}: ${dmy(validTo)}`,
        link: `/fleet/compliances/${row.id}`,
        resource: { type: 'fleet.compliance', id: row.id },
      })
    sent++
  }
  return sent
}

async function remindServices(t: FleetTables, ctx: HandlerContext, today: string, lead: { km: number; days: number }): Promise<number> {
  let sent = 0
  for (const { row, vehicle, daysLeft, kmLeft } of await dueServices(t, today, lead)) {
    if (row.reminded_on) continue
    await t.services.update({ id: row.id }, { reminded_on: today })
    const type = await t.serviceTypes.findOne({ id: row.type_id })
    const when = [row.next_due_on && daysLeft !== null ? dmy(row.next_due_on) : '', kmLeft === null ? '' : kmLeft > 0 ? __('{kmLeft} km kaldı', { kmLeft }) : __('{kmLeft} km geçti', { kmLeft: -kmLeft })].filter(Boolean).join(', ')
    if (vehicle.manager_id)
      await ctx.notifications.notify([vehicle.manager_id], {
        kind: 'fleet.service-due',
        title: sourceText('{plate}: {name} zamanı geldi', { plate: vehicle.plate, name: type?.name ?? 'servis' }),
        body: when,
        link: `/fleet/services/${row.id}`,
        resource: { type: 'fleet.service', id: row.id },
      })
    sent++
  }
  return sent
}

export function dailyCommandHandler({ t }: FleetDeps): CommandHandlerRegistration<Record<string, never>, DailyRunDto> {
  return {
    command: RunFleetDaily,
    access: { permission: 'fleet.compliance.run' },
    async handle(_input, ctx) {
      const today = localDate(ctx.now())
      const settings = await loadSettings(t.settings)
      for (const v of await t.vehicles.find()) if (v.driver_id) await syncDriver(t, ctx, v.id)
      const installments = settings.openMtv ? await openInstallments(t, ctx, today) : 0
      const reminded = await remindCompliance(t, ctx, today, parseReminderDays(settings.reminderDays) ?? [])
      const servicesDue = await remindServices(t, ctx, today, { km: settings.serviceLeadKm, days: settings.serviceLeadDays })
      return { reminded, servicesDue, installments }
    },
  }
}

export const daily: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(RunFleetDaily, {})
    },
  },
  schedule: (cron) => ({ name: 'fleet.daily', job: Job, cron }),
}
