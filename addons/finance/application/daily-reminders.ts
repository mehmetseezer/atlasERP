/**
 * Finansın sabah hatırlatmaları (ADR-0081). Her gün 08.00'de (ATLAS_FINANCE_REMINDERS_CRON ile değişir) gider: söz günü dün geçen ve
 * bugün aranacak müşteri görüşmeyi yazana, vadesi dün geçen fatura satış temsilcisine, yaklaşan düzenli ödeme sorumlusuna.
 * Tarihe tam uyan kayıtlara bakılır; her konu bir kez bildirilir.
 */
import { AuthorizationError, __, sourceText } from '@atlas/kernel'
import { defineCommand, defineJob, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration } from '@atlas/sdk'
import { promiseKept } from '../domain/collection.ts'
import { agingAmounts, agingRows, openSlicesAt, placeOf } from './aging.ts'
import { COLLECT, PARTNER_RESOURCE, lastNotes, paidSince } from './collections.ts'
import { LOCAL_CURRENCY, today, type FinanceDeps } from './deps.ts'
import { addDays, printed } from './format.ts'
import { partnerNames } from './invoices.ts'
import { dueDates } from './planned-payments.ts'
import { invoiceTypes } from './settlement.ts'
import { loadSettings } from './settings.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendFinanceReminders = defineCommand<Record<string, never>, { readonly sent: number }>('finance.send-reminders.v1')
const Job = defineJob<void>('finance.reminders')
const LISTED = 5

export function financeReminderHandlers(deps: FinanceDeps) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: SendFinanceReminders,
    access: COLLECT,
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const day = today(ctx)
      const yesterday = addDays(day, -1)
      const [settings, entries, notes, names, plans] = await Promise.all([
        loadSettings(deps),
        deps.t.ledger.find({}),
        lastNotes(deps),
        partnerNames(deps),
        deps.t.plannedPayments.find({ is_active: 1 }),
      ])
      const owner = settings.collectionOwnerUserId
      const name = (id: string) => names.get(id)?.name ?? ''
      let sent = 0
      const notify = async (to: string | null, message: { kind: string; title: string; body: string; link: string; resource?: { type: string; id: string } }) => {
        if (to) sent += await ctx.notifications.notify([to], message)
      }

      const { partners } = await agingRows(deps, entries, 'receivable', day)
      for (const [partnerId, n] of notes) {
        const row = partners.get(partnerId)
        const overdue = row ? agingAmounts(row.sums).overdue : '0'
        if (Number(overdue) <= 0) continue
        const broken = n.result === 'promised' && n.promise_date === yesterday && !promiseKept({ promiseAmount: n.promise_amount, paidSince: paidSince(entries, n) })
        const due = n.result !== 'promised' && n.follow_up_on === day
        if (!broken && !due) continue
        await notify(n.created_by ?? owner, {
          kind: broken ? 'finance.promise-broken' : 'finance.collection-due',
          title: broken ? sourceText('Müşteri söz verdiği gün ödemedi') : sourceText('Bugün aranacak müşteri'),
          body: `${name(partnerId)} · ${sourceText('vadesi geçen {amount} TL', { amount: printed.money(overdue) })}`,
          link: `/finance/partners/${partnerId}#collection`,
          resource: { type: PARTNER_RESOURCE, id: partnerId },
        })
      }

      const late = (await openSlicesAt(deps, entries, day)).filter((s) => s.dueDate === yesterday)
      const types = await invoiceTypes(deps, late.map((s) => s.entry))
      const byUser = new Map<string, typeof late>()
      for (const s of late) {
        const place = placeOf(s, types)
        if (place.side !== 'receivable' || place.unapplied) continue
        const user = (await deps.partners.get(s.entry.partner_id))?.salesRepUserId ?? owner
        if (user) byUser.set(user, [...(byUser.get(user) ?? []), s])
      }
      for (const [user, list] of byUser)
        await notify(user, {
          kind: 'finance.invoice-overdue',
          title: sourceText('{count} satış faturasının vadesi dün geçti', { count: list.length }),
          body: list.slice(0, LISTED).map((s) => `${name(s.entry.partner_id)} · ${s.entry.doc_no} · ${printed.money(s.amount.toDecimalString())} ${s.amount.currency}`).join('; '),
          link: '/finance/collections',
        })

      if (settings.plannedNoticeDays) {
        const target = addDays(day, settings.plannedNoticeDays)
        const dates = await dueDates(deps, plans, target)
        for (const p of plans)
          if (dates.get(p.id)?.includes(target))
            await notify(owner ?? p.created_by, {
              kind: 'finance.planned-payment-due',
              title: sourceText('{days} gün sonra ödenecek: {name}', { days: settings.plannedNoticeDays, name: p.name }),
              body: `${printed.day(target)} · ${printed.money(p.amount)} ${LOCAL_CURRENCY}`,
              link: `/finance/planned-payments/${p.id}`,
            })
      }
      return { sent }
    },
  }
  return [send]
}

export const financeReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendFinanceReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'finance.reminders', job: Job, cron }),
}
