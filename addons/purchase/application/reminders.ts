/**
 * Satın alma hatırlatmaları (ADR-0072). Her sabah 08.00'de (ATLAS_PURCHASE_REMINDERS_CRON ile değişir) alıcıya teslim günü
 * dün geçen siparişi, teyit süresi bugün dolan siparişi, son günü gelip teklifi eksik olan isteği ve 30 gün içinde bitecek
 * sözleşmeyi bildirir. Tarihe tam uyan kayıtlara bakılır; her konu bir kez bildirilir.
 */
import { AuthorizationError, __, sourceText } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration } from '@atlas/sdk'
import { dueDate } from '../domain/progress.ts'
import { AGREEMENT_RESOURCE } from './agreements.ts'
import { ORDER_RESOURCE, O_UPDATE, today, type PurchaseDeps } from './deps.ts'
import { printed } from './format.ts'
import { addDays } from './insights.ts'
import { RFQ_RESOURCE, ids } from './rfqs.ts'
import { loadSettings } from './settings.ts'
import { supplierNames } from './supplier-prices.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendPurchaseReminders = defineCommand<Record<string, never>, { readonly sent: number }>('purchase.send-reminders.v1')
const Job = defineJob<void>('purchase.reminders')
const AGREEMENT_NOTICE_DAYS = 30

interface Reminder {
  readonly to: string | null
  readonly kind: string
  readonly title: string
  readonly body: string
  readonly type: string
  readonly id: string
  readonly link: string
}

export function reminderCommandHandlers(deps: PurchaseDeps) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: SendPurchaseReminders,
    access: O_UPDATE,
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const day = today(ctx)
      const yesterday = addDays(day, -1)
      const [orders, rfqs, bids, agreements, settings, names] = await Promise.all([
        deps.t.orders.select({ where: { status: 'confirmed', receipt_status: { in: ['none', 'partial'] } } }),
        deps.t.rfqs.select({ where: { status: { in: ['sent', 'bids_received'] }, deadline: day } }),
        deps.t.bids.find({}),
        deps.t.agreements.find({ status: 'active', valid_to: addDays(day, AGREEMENT_NOTICE_DAYS) }),
        loadSettings(deps),
        supplierNames(deps),
      ])
      const name = (id: string) => names.get(id)?.name ?? ''
      const order = (o: (typeof orders)[number]) => ({ to: o.buyer_user_id, type: ORDER_RESOURCE, id: o.id, link: `/purchase/orders/${o.id}` })
      const due: Reminder[] = [
        ...orders
          .filter((o) => dueDate(o) === yesterday)
          .map((o) => ({ ...order(o), kind: 'purchase.order-late', title: sourceText('Tedarikçinin teslimi gecikti'), body: `${name(o.supplier_id)} · ${o.number}` })),
        ...orders
          .filter((o) => o.receipt_status === 'none' && o.sent_at && !o.acknowledged_at && addDays(localDate(new Date(o.sent_at)), settings.ack_days) === day)
          .map((o) => ({ ...order(o), kind: 'purchase.order-unacknowledged', title: sourceText('Tedarikçi siparişi teyit etmedi'), body: `${name(o.supplier_id)} · ${o.number}` })),
        ...rfqs.flatMap((r) => {
          const missing = ids(r.supplier_ids).filter((s) => !bids.some((b) => b.rfq_id === r.id && b.supplier_id === s))
          return missing.length
            ? [
                {
                  to: r.buyer_user_id,
                  kind: 'purchase.rfq-deadline',
                  title: sourceText('Teklif isteğinin son günü, teklif vermeyen var'),
                  body: `${r.number} · ${missing.map(name).join(', ')}`,
                  type: RFQ_RESOURCE,
                  id: r.id,
                  link: `/purchase/rfqs/${r.id}`,
                },
              ]
            : []
        }),
        ...agreements.map((a) => ({
          to: a.buyer_user_id,
          kind: 'purchase.agreement-expiring',
          title: sourceText('Çerçeve sözleşmenin süresi doluyor'),
          body: `${name(a.supplier_id)} · ${a.number} · ${printed.day(a.valid_to)}`,
          type: AGREEMENT_RESOURCE,
          id: a.id,
          link: `/purchase/agreements/${a.id}`,
        })),
      ]
      let sent = 0
      for (const d of due) {
        if (!d.to) continue
        await ctx.notifications.notify([d.to], { kind: d.kind, title: d.title, body: d.body, link: d.link, resource: { type: d.type, id: d.id } })
        sent += 1
      }
      return { sent }
    },
  }
  return [send]
}

export const purchaseReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendPurchaseReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'purchase.reminders', job: Job, cron }),
}
