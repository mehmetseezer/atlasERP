/**
 * Kredi limiti ve risk durumu (Modül Kitapçığı contacts, "Durum makinesi" ve sözleşmeler).
 * Limit yalnızca tanımdır; kullanılan tutarı `finance` hesaplar. Risk geçişleri gerekçe ister
 * ve etkinlik akışına yazılır.
 */
import { Money, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetPartnerCredit,
  PartnerRiskChangedV1,
  PartnerUpdatedV1,
  SetPartnerCreditLimit,
  SetPartnerRiskStatus,
  type PartnerCreditDto,
  type RiskStatusDto,
} from '../contracts/index.ts'
import { RISK_STATUSES, RISK_LABELS } from '../domain/partner.ts'
import { loadPartner, lockPartner, type ContactsDeps } from './partners.ts'
import type { PartnerRow } from './rows.ts'
import { loadSettings, notifyIds } from './settings.ts'

const READ = { permission: 'contacts.partner.read' } as const
const RISK = { permission: 'contacts.partner.risk' } as const
const AMOUNT = /^\d{1,13}([.,]\d{1,4})?$/

export const toCredit = (r: PartnerRow): PartnerCreditDto => ({
  partnerId: r.id,
  code: r.code,
  name: r.name,
  creditLimit: r.credit_limit,
  currency: r.credit_limit_currency,
  riskStatus: r.risk_status as RiskStatusDto,
  riskReason: r.blocked_reason,
})

export function creditQueryHandlers(deps: ContactsDeps) {
  const get: QueryHandlerRegistration<{ id: string }, PartnerCreditDto> = {
    query: GetPartnerCredit,
    access: READ,
    async handle(input, ctx) {
      return toCredit(await loadPartner(deps, ctx, String(input?.id ?? '')))
    },
  }
  return [get]
}

export function creditCommandHandlers(deps: ContactsDeps) {
  const setLimit: CommandHandlerRegistration<
    { id: string; creditLimit?: string; currency?: string },
    PartnerCreditDto
  > = {
    command: SetPartnerCreditLimit,
    access: RISK,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const creditLimit = r.text('creditLimit', { pattern: AMOUNT, patternMessage: __('tutar (150000,00)') })
      const currency = r.text('currency', { pattern: /^[A-Z]{3}$/, patternMessage: __('para birimi kodu') })
      if (creditLimit && !currency) r.issues.push({ path: 'currency', message: __('zorunlu') })
      r.done()
      return { id, ...(creditLimit ? { creditLimit, currency: currency! } : {}) }
    },
    async handle(input, ctx) {
      const before = await lockPartner(deps, ctx, input.id)
      let amount: string | null = null
      let currency: string | null = null
      if (input.creditLimit && input.currency) {
        if (!(await deps.refs.currency(input.currency)))
          throw new ValidationError(__('Geçersiz girdi'), [{ path: 'currency', message: __('listede yok') }])
        amount = Money.parse(input.creditLimit.replace(',', '.'), input.currency).toDecimalString()
        currency = input.currency
      }
      if (amount === before.credit_limit && currency === before.credit_limit_currency) return toCredit(before)
      const patch = {
        credit_limit: amount,
        credit_limit_currency: currency,
        updated_at: ctx.now().toISOString(),
        version: before.version + 1,
      }
      await deps.t.partners.update({ id: before.id }, patch)
      ctx.audit.resource('contacts.partner', before.id, {
        credit_limit: { before: before.credit_limit, after: amount },
        credit_limit_currency: { before: before.credit_limit_currency, after: currency },
      })
      const text = amount ? `${amount} ${currency}` : __('tanımsız')
      await ctx.activity.note('contacts.partner', before.id, sourceText('Kredi limiti değişti: {text}.', { text }))
      ctx.publish(PartnerUpdatedV1, { partnerId: before.id, changed: ['creditLimit'] }, { aggregateId: before.id })
      return toCredit({ ...before, ...patch })
    },
  }

  const setRisk: CommandHandlerRegistration<{ id: string; status: RiskStatusDto; reason: string }, PartnerCreditDto> = {
    command: SetPartnerRiskStatus,
    access: RISK,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const status = r.text('status', { required: true }) ?? ''
      if (status && !RISK_STATUSES.includes(status as RiskStatusDto))
        r.issues.push({ path: 'status', message: __('geçersiz') })
      const reason = r.text('reason', { required: true, max: 500 }) ?? ''
      if (reason && reason.length < 5) r.issues.push({ path: 'reason', message: __('en az 5 karakter') })
      r.done()
      return { id, status: status as RiskStatusDto, reason }
    },
    async handle(input, ctx) {
      const before = await lockPartner(deps, ctx, input.id)
      const from = before.risk_status as RiskStatusDto
      if (from === input.status)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'status', message: __('cari zaten bu durumda') }])
      const patch = {
        risk_status: input.status,
        blocked_reason: input.reason,
        updated_at: ctx.now().toISOString(),
        version: before.version + 1,
      }
      await deps.t.partners.update({ id: before.id }, patch)
      ctx.audit.resource('contacts.partner', before.id, {
        risk_status: { before: from, after: input.status },
        blocked_reason: { before: before.blocked_reason, after: input.reason },
      })
      await ctx.activity.note(
        'contacts.partner',
        before.id,
        sourceText('Risk durumu {from} → {status}. Gerekçe: {reason}', { from: RISK_LABELS[from], status: RISK_LABELS[input.status], reason: input.reason })
      )
      ctx.publish(
        PartnerRiskChangedV1,
        { partnerId: before.id, from, to: input.status, reason: input.reason },
        { aggregateId: before.id }
      )
      const recipients = [
        ...new Set([
          ...(before.sales_rep_user_id ? [before.sales_rep_user_id] : []),
          ...notifyIds(await loadSettings(deps)),
        ]),
      ].filter((id) => id !== ctx.principal?.userId)
      if (recipients.length)
        await ctx.notifications.notify(recipients, {
          kind: 'contacts.partner-risk-changed',
          link: `/contacts/partners/${before.id}`,
          resource: { type: 'contacts.partner', id: before.id },
          title: sourceText('{code} · {name}: risk durumu {status}', { code: before.code, name: before.name, status: RISK_LABELS[input.status] }),
          body: input.reason,
        })
      return toCredit({ ...before, ...patch })
    },
  }

  return [setLimit, setRisk]
}
