/**
 * Satış hatırlatmaları (ADR-0070). Her sabah 08.00'de (ATLAS_SALES_REMINDERS_CRON ile değişir) temsilciye takip günü gelen
 * teklifi, üç gün içinde süresi dolacak teklifi ve teslim günü dün geçen siparişi bildirir. Tarihe tam uyan kayıtlara
 * bakılır; her konu bir kez bildirilir.
 */
import { AuthorizationError, __, sourceText } from '@atlas/kernel'
import { defineCommand, defineJob, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration } from '@atlas/sdk'
import { dueDate } from '../domain/progress.ts'
import { ORDER_RESOURCE, O_UPDATE, QUOTATION_RESOURCE, type SalesDeps } from './deps.ts'
import { addDays, customerNames, today } from './documents.ts'
import { documentNo } from './format.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendSalesReminders = defineCommand<Record<string, never>, { readonly sent: number }>('sales.send-reminders.v1')
const Job = defineJob<void>('sales.reminders')

export function reminderCommandHandlers(deps: SalesDeps) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: SendSalesReminders,
    access: O_UPDATE,
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const day = today(ctx)
      const yesterday = addDays(day, -1)
      const undelivered = { status: 'confirmed', delivery_status: { in: ['none', 'partial'] } } as const
      const [followUps, expiring, promised, requested, names] = await Promise.all([
        deps.t.quotations.find({ status: 'sent', follow_up_date: day }),
        deps.t.quotations.select({ where: { status: { in: ['draft', 'sent'] }, valid_until: addDays(day, 3) } }),
        deps.t.orders.select({ where: { ...undelivered, committed_date: yesterday } }),
        deps.t.orders.select({ where: { ...undelivered, requested_date: yesterday } }),
        customerNames(deps),
      ])
      const late = new Map([...promised, ...requested].filter((o) => dueDate(o) === yesterday).map((o) => [o.id, o]))
      const name = (id: string) => names.get(id)?.name ?? ''
      const due = [
        // Süresi dolmuş teklif aranmaz, yenilenir.
        ...followUps
          .filter((q) => q.valid_until >= day)
          .map((q) => ({ kind: 'sales.quotation-follow-up', title: sourceText('Teklif için müşteriyi arama günü'), q, no: documentNo(q), type: QUOTATION_RESOURCE, path: 'quotations' })),
        ...expiring.map((q) => ({ kind: 'sales.quotation-expiring', title: sourceText('Teklifin süresi üç gün sonra doluyor'), q, no: documentNo(q), type: QUOTATION_RESOURCE, path: 'quotations' })),
        ...[...late.values()].map((o) => ({ kind: 'sales.order-late', title: sourceText('Siparişin teslim tarihi geçti'), q: o, no: o.number, type: ORDER_RESOURCE, path: 'orders' })),
      ]
      let sent = 0
      for (const { kind, title, q, no, type, path } of due) {
        if (!q.sales_rep_user_id) continue
        sent += await ctx.notifications.notify([q.sales_rep_user_id], {
          kind,
          title,
          body: `${no} · ${name(q.customer_id)}`,
          link: `/sales/${path}/${q.id}`,
          resource: { type, id: q.id },
        })
      }
      return { sent }
    },
  }
  return [send]
}

export const salesReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendSalesReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'sales.reminders', job: Job, cron }),
}
