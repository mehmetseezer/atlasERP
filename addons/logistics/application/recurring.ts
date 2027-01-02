/** Hat fiyatı, düzenli işlerin açılması ve imzalı irsaliye (ADR-0078). */
import { AtlasError, ConflictError, NotFoundError, __, sourceText } from '@atlas/kernel'
import { defineJob, ID, InputReader, localDate, type CommandBus, type CommandHandlerRegistration, type JobRegistration, type QueryHandlerRegistration, type ScheduleRegistration } from '@atlas/sdk'
import { CreateOrder, GetOrder, GetOrderRate, GetSchedule, ListSchedules, OpenScheduledOrders, ReceiveOrderPod, type OrderDto, type OrderRateDto } from '../contracts/index.ts'
import { addDays } from '../domain/charges.ts'
import { pickRate, rateAmount, type LaneJob } from '../domain/rates.ts'
import { dueDays } from '../domain/schedule.ts'
import type { LogisticsDeps } from './deps.ts'
import { assertWholeJob } from './leg-rules.ts'
import { orderChanges, toOrder, type OrderRow } from './order.ts'
import { toRate } from './rate.ts'
import { invalid } from './rules.ts'
import type { ScheduleRow } from './schedule.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

export async function findRate(t: Pick<LogisticsDeps['t'], 'rates'>, customerId: string, job: LaneJob): Promise<OrderRateDto | null> {
  const rate = pickRate((await t.rates.find({ customer_id: customerId })).map(toRate), job)
  return rate ? { rateId: rate.id, basis: rate.basis, price: rate.price, amount: rateAmount(rate, job) } : null
}

/** Örnek işten yeni günün işi; müşterinin referansı, ek ücretler ve ayaklar taşınmaz. */
function copyOf(o: OrderDto, loadOn: string) {
  const shift = o.unloadOn ? Math.round((Date.parse(o.unloadOn) - Date.parse(o.loadOn)) / 86_400_000) : null
  return {
    customerId: o.customerId,
    ownerId: o.ownerId,
    loadPlace: o.loadPlace,
    loadAddress: o.loadAddress,
    loadOn,
    loadTime: o.loadTime,
    loadContact: o.loadContact,
    stops: o.stops.map(({ kind, place, address, contact }) => ({ kind, place, address, contact })),
    unloadPlace: o.unloadPlace,
    unloadAddress: o.unloadAddress,
    ...(shift === null ? {} : { unloadOn: addDays(loadOn, shift) }),
    unloadTime: o.unloadTime,
    receiver: o.receiver,
    receiverPhone: o.receiverPhone,
    loadType: o.loadType,
    cargo: o.cargo,
    ...(o.weightKg ? { weightKg: o.weightKg } : {}),
    ...(o.pallets === null ? {} : { pallets: o.pallets }),
    ...(o.body ? { body: o.body } : {}),
    ...(o.box ? { box: o.box } : {}),
    unNo: o.unNo,
    ...(o.depot && o.warehouseId ? { depot: o.depot, warehouseId: o.warehouseId, goodsOwner: o.goodsOwner, goods: o.goods } : {}),
    notes: o.notes,
  }
}

const planOf = (s: ScheduleRow) => ({ weekdays: new Set(DAYS.flatMap((d, i) => (s[d] ? [i] : []))), leadDays: s.lead_days, startsOn: s.starts_on, endsOn: s.ends_on, openedUntil: s.opened_until })

export function recurringCommandHandlers(deps: LogisticsDeps, commands: () => CommandBus) {
  const { t } = deps
  const open: CommandHandlerRegistration<{ id: string }, { opened: readonly string[] }> = {
    command: OpenScheduledOrders,
    access: { permission: 'logistics.order.create' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      const row = await t.schedules.lockForUpdate({ id })
      if (!row) throw new NotFoundError(__('Düzenli iş bulunamadı.'))
      if (!row.active) return { opened: [] }
      const sample = toOrder((await t.orders.findOne({ id: row.order_id }))!)
      const opened: string[] = []
      // Örnek işin kendi günü zaten açıktır.
      const days = dueDays(planOf(row), localDate(ctx.now())).filter((d) => d !== sample.loadOn)
      for (const day of days) {
        const input = copyOf(sample, day)
        const rate = await findRate(t, sample.customerId, { ...sample, loadOn: day })
        const saleAmount = rate?.amount ?? sample.saleAmount
        opened.push((await commands().dispatch(CreateOrder, { ...input, ...(saleAmount ? { saleAmount } : {}) })).number)
      }
      if (days.length) {
        await t.schedules.update({ id }, { opened_until: days.at(-1)! })
        ctx.audit.resource('logistics.schedule', id)
        if (ctx.principal?.kind === 'system')
          await ctx.notifications.notify([sample.ownerId], {
            kind: 'logistics.schedule-opened',
            title: sourceText('Düzenli iş açıldı: {name}', { name: row.name }),
            body: opened.join(', '),
            link: '/logistics/orders',
            resource: { type: 'logistics.schedule', id },
          })
      }
      return { opened }
    },
  }
  const pod: CommandHandlerRegistration<{ id: string; version: number; receivedOn?: string }, OrderDto> = {
    command: ReceiveOrderPod,
    access: { permission: 'logistics.order.deliver' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const receivedOn = r.text('receivedOn', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
      r.done()
      return { id, version, ...(receivedOn ? { receivedOn } : {}) }
    },
    async handle({ id, version, receivedOn }, ctx) {
      const before = await t.orders.lockForUpdate({ id })
      if (!before) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
      assertWholeJob(before)
      if (before.status !== 'delivered' && before.status !== 'invoiced') throw new ConflictError(__('İmzalı irsaliye, iş teslim edildikten sonra kaydedilir.'))
      if (receivedOn && receivedOn > localDate(ctx.now())) throw invalid('receivedOn', __('gelecekte olamaz'))
      if (receivedOn && before.delivered_on && receivedOn < before.delivered_on) throw invalid('receivedOn', __('teslim gününden önce olamaz'))
      const patch: Partial<OrderRow> = { pod_on: receivedOn ?? null, updated_at: ctx.now().toISOString() }
      const after = { ...before, ...patch, version: await t.orders.updateVersioned({ id }, version, patch) }
      ctx.audit.resource('logistics.order', id, orderChanges(before, after))
      return toOrder(after)
    },
  }
  return [open, pod]
}

export function recurringQueryHandlers({ t }: LogisticsDeps) {
  const rate: QueryHandlerRegistration<{ id: string }, OrderRateDto | null> = {
    query: GetOrderRate,
    access: { permission: 'logistics.order.read' },
    async handle({ id }) {
      const row = await t.orders.findOne({ id })
      if (!row) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
      return row.parent_id ? null : findRate(t, row.customer_id, toOrder(row))
    },
  }
  return [rate]
}

const Job = defineJob<void>('logistics.open-schedules')
/** Her gün 05.00'te (ATLAS_LOGISTICS_SCHEDULES_CRON ile değişir). Açılamayan düzenli iş ötekileri durdurmaz. */
export const scheduledOrders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      for (const s of (await ctx.queries.ask(ListSchedules, {})).filter((x) => x.active)) {
        try {
          await ctx.commands.dispatch(OpenScheduledOrders, { id: s.id })
        } catch (error) {
          if (!(error instanceof AtlasError)) throw error
          const { orderId } = await ctx.queries.ask(GetSchedule, { id: s.id })
          const { ownerId } = await ctx.queries.ask(GetOrder, { id: orderId })
          await ctx.notifications.notify([ownerId], {
            kind: 'logistics.schedule-failed',
            title: sourceText('Düzenli iş açılamadı: {name}', { name: s.name }),
            body: error.message,
            link: `/logistics/schedules/${s.id}`,
            resource: { type: 'logistics.schedule', id: s.id },
          })
        }
      }
    },
  },
  schedule: (cron) => ({ name: 'logistics.open-schedules', job: Job, cron }),
}
