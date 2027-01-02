/**
 * Stok bildirimleri (Modül Kitapçığı stock, "Bildirimler"): SKT yaklaşan lot ve geciken transfer
 * (her sabah, zamanlanmış iş), stoğu tükenen ürün (sevk doğrulanınca) ve eşik üstü sayım farkı
 * (sayım onaylanınca). Alıcılar stok ayarlarındaki "depo sorumluları"dır.
 */
import { sourceText } from '@atlas/kernel'
import { localDate, defineJob, type CommandHandlerRegistration, type HandlerContext, type JobRegistration, type ScheduleRegistration } from '@atlas/sdk'
import { LowStockV1, RunReplenishment, SendStockAlerts, type StockAlertsResult } from '../contracts/index.ts'
import { QTY, VALUE, format, parse } from '../domain/decimal.ts'
import { COUNT_RESOURCE, SETTINGS, TRANSFER_RESOURCE, type StockDeps } from './deps.ts'
import { ruleQty } from './replenishment.ts'
import { isStock, type PostedMove } from './moves.ts'
import type { CountRow, TransferRow } from './rows.ts'
import { alertUsers, loadSettings } from './settings.ts'
import { OWN, isHeld, locationMap } from './stock-queries.ts'

type Ctx = Pick<HandlerContext, 'now' | 'notifications' | 'publish'>

const DAY = 86_400_000
const LATE_STATUSES = new Set(['draft', 'waiting', 'ready'])
const list = (items: readonly string[], max = 5) => items.slice(0, max).join(', ') + (items.length > max ? ` ve ${items.length - max} tane daha` : '')

/** Ayarlarda alıcı yoksa sessizce geçer. */
async function notify(deps: StockDeps, ctx: Ctx, input: Parameters<Ctx['notifications']['notify']>[1]): Promise<number> {
  const to = alertUsers(await loadSettings(deps))
  return to.length ? ctx.notifications.notify(to, input) : 0
}

/** Sayım onaylanınca: toplam mutlak fark değeri eşiği aşarsa bildirir. */
export async function countDifferenceAlert(deps: StockDeps, ctx: Ctx, c: CountRow, posted: readonly PostedMove[]): Promise<void> {
  const threshold = (await loadSettings(deps)).count_alert_value
  if (!threshold || !posted.length) return
  const total = posted.reduce((a, p) => a + parse(p.move.value, VALUE), 0n)
  if (total <= parse(threshold, VALUE)) return
  await notify(deps, ctx, {
    kind: 'stock.count-difference',
    title: sourceText('{number}: sayım farkı eşiği aşıldı', { number: c.number }),
    body: sourceText('{count} fark hareketinin toplam değeri {VALUE} (eşik {threshold}).', { count: posted.length, VALUE: format(total, VALUE), threshold }),
    link: `/stock/counts/${c.id}`,
    resource: { type: COUNT_RESOURCE, id: c.id },
  })
}

/**
 * Çıkış yapan transfer doğrulanınca: depodaki kullanılabilir miktarı sıfıra ya da altına düşen
 * ürünler için `stock.low-stock.v1` yayınlar ve bildirir. Yeniden sipariş kuralı varsa kritik seviye
 * kuralın en az miktarıdır.
 */
export async function lowStockCheck(deps: StockDeps, ctx: Ctx, t: TransferRow, variantIds: readonly string[]): Promise<void> {
  const all = await locationMap(deps)
  const from = all.get(t.from_location_id)
  if (!from || !isStock(from)) return
  const low: string[] = []
  let empty = 0
  for (const variantId of new Set(variantIds)) {
    let onHand = 0n
    let free = 0n
    for (const q of await deps.t.quants.find({ variant_id: variantId, ...OWN })) {
      const l = all.get(q.location_id)
      if (!l || l.warehouse_id !== t.warehouse_id) continue
      const qty = parse(q.qty, QTY)
      onHand += qty
      free += qty - parse(q.reserved_qty, QTY) - (isHeld(l) ? qty : 0n)
    }
    const rule = await deps.t.reorderRules.findOne({ variant_id: variantId, warehouse_id: t.warehouse_id, active: 1 })
    const threshold = ruleQty(rule?.min_qty ?? null)
    if (rule ? free >= threshold && free > 0n : free > 0n) continue
    ctx.publish(LowStockV1, { variantId, warehouseId: t.warehouse_id, onHand: format(onHand, QTY), available: format(free, QTY), threshold: format(threshold, QTY) })
    const p = await deps.catalog.product(variantId)
    low.push(p ? p.code : variantId)
    if (free <= 0n) empty++
  }
  if (low.length)
    await notify(deps, ctx, {
      kind: 'stock.low-stock',
      title:
        low.length === 1
          ? `${low[0]}: ${empty ? sourceText('stokta kullanılabilir miktar kalmadı') : sourceText('stok en az miktarın altına indi')}`
          : sourceText('{count} üründe {count2}', { count: low.length, count2: empty === low.length ? sourceText('kullanılabilir stok kalmadı') : sourceText('stok kritik seviyede') }),
      body: sourceText('{number} sonrası: {low}.', { number: t.number, low: list(low) }),
      link: `/stock/transfers/${t.id}`,
      resource: { type: TRANSFER_RESOURCE, id: t.id },
    })
}

export function alertCommandHandlers(deps: StockDeps) {
  const send: CommandHandlerRegistration<Record<string, never>, StockAlertsResult> = {
    command: SendStockAlerts,
    access: SETTINGS,
    validate: () => ({}),
    async handle(_input, ctx) {
      const s = await loadSettings(deps)
      const today = localDate(ctx.now())
      const limit = new Date(Date.parse(today) + s.expiry_alert_days * DAY).toISOString().slice(0, 10)
      const all = await locationMap(deps)
      const lots = new Map((await deps.t.lots.find()).filter((l) => l.expiry_date && l.expiry_date <= limit).map((l) => [l.id, l]))
      const expiring = new Set<string>()
      for (const q of await deps.t.quants.find()) {
        const l = all.get(q.location_id)
        if (q.lot_id && lots.has(q.lot_id) && l && isStock(l) && parse(q.qty, QTY) > 0n) expiring.add(q.lot_id)
      }
      const late = (await deps.t.transfers.find({}, { orderBy: [['scheduled_date', 'asc']] })).filter(
        (t) => LATE_STATUSES.has(t.status) && t.scheduled_date < today
      )
      let notified = 0
      if (expiring.size) {
        const codes = [...expiring].map((id) => lots.get(id)!).sort((a, b) => a.expiry_date!.localeCompare(b.expiry_date!)).map((l) => l.code)
        notified += await notify(deps, ctx, {
          kind: 'stock.expiry-approaching',
          title: sourceText('{count} lotun son kullanma tarihi {expiry_alert_days} gün içinde doluyor', { count: expiring.size, expiry_alert_days: s.expiry_alert_days }),
          body: list(codes),
          link: '/stock/reports/expiry',
        })
      }
      if (late.length)
        notified += await notify(deps, ctx, {
          kind: 'stock.transfer-late',
          title: late.length === 1 ? sourceText('{number} gecikti', { number: late[0]!.number }) : sourceText('{count} transfer emri gecikti', { count: late.length }),
          body: sourceText('Planlanan tarihi geçmiş: {number}.', { number: list(late.map((t) => t.number)) }),
          link: late.length === 1 ? `/stock/transfers/${late[0]!.id}` : '/stock/workspace',
          ...(late.length === 1 ? { resource: { type: TRANSFER_RESOURCE, id: late[0]!.id } } : {}),
        })
      return { expiringLots: expiring.size, lateTransfers: late.length, notified }
    },
  }
  return [send]
}

/** Her sabah şirket başına çalışan bildirim taraması. */
export const DailyStockAlertsJob = defineJob<void>('stock.daily-alerts')

export function alertJobs(): { job: JobRegistration<void>; schedule: (cron: string) => ScheduleRegistration } {
  return {
    job: {
      job: DailyStockAlertsJob,
      maxAttempts: 3,
      handle: async (_payload, ctx) => {
        await ctx.commands.dispatch(SendStockAlerts, {})
        // Kuralı olan ürünlerin eksiği satın almada ve üretimde taslak olarak hazır bekler.
        await ctx.commands.dispatch(RunReplenishment, {})
      },
    },
    schedule: (cron) => ({ name: 'stock.daily-alerts', job: DailyStockAlertsJob, cron }),
  }
}
