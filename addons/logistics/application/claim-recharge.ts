/** Hasarın nakliyeciye yansıtılması ve işin zararı (ADR-0080). */
import { ConflictError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { compareDecimals, ID, InputReader, localDate, sumDecimals, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetOrderClaimLoss, RechargeClaim, type ClaimDto } from '../contracts/index.ts'
import { claimChanges, toClaim, type ClaimRow } from './claim.ts'
import type { LogisticsDeps } from './deps.ts'
import { invalid } from './rules.ts'

const DAMAGE: Readonly<Record<string, (x: Record<string, string>) => string>> = {
  damaged: (x) => sourceText('Hasar bedeli ({number})', x),
  short: (x) => sourceText('Eksik mal bedeli ({number})', x),
  lost: (x) => sourceText('Kayıp mal bedeli ({number})', x),
  late: (x) => sourceText('Geç teslim bedeli ({number})', x),
  other: (x) => sourceText('Zarar bedeli ({number})', x),
}

const accepted = (c: Pick<ClaimRow, 'status'>) => c.status === 'accepted' || c.status === 'settled'

export function claimRechargeCommandHandlers({ t, s }: LogisticsDeps) {
  const recharge: CommandHandlerRegistration<{ id: string; version: number }, ClaimDto> = {
    command: RechargeClaim,
    access: { permission: 'logistics.claim.recharge' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id, version }
    },
    async handle({ id, version }, ctx) {
      const claim = await t.claims.lockForUpdate({ id })
      if (!claim) throw new NotFoundError(__('Hasar kaydı bulunamadı.'))
      if (!accepted(claim)) throw new ConflictError(__('Yansıtma faturası, hasar kabul edilince açılır.'))
      if (claim.liable !== 'carrier') throw invalid('liable', __('fatura için "Nakliyeci" seçili olmalı'))
      if (!claim.recover_amount || compareDecimals(claim.recover_amount, '0') <= 0) throw invalid('recoverAmount', __('nakliyecinin ödeyeceği tutarı yazın'))
      if (claim.invoice_id && (await s.invoiceExists('sale', claim.invoice_id))) throw new ConflictError(__('Bu hasarın yansıtma faturası zaten var.'))
      const order = (await t.orders.findOne({ id: claim.order_id }))!
      const jobs = order.has_legs ? await t.orders.find({ parent_id: order.id }) : [order]
      const trips = (await Promise.all([...new Set(jobs.flatMap((o) => o.trip_id ?? []))].map((trip) => t.trips.findOne({ id: trip })))).flatMap((x) => x ?? [])
      const carriers = [...new Set(trips.flatMap((x) => x.carrier_id ?? []))]
      if (!carriers.length) throw new ValidationError(__('Bu işi nakliyeci taşımamış.'), [])
      if (carriers.length > 1) throw invalid('orderId', __('işi birden çok nakliyeci taşımış; hasarın olduğu ayağı seçin'))
      const carrier = (await t.carriers.findOne({ id: carriers[0]! }))!
      const invoiceId = await s.draftInvoice('sale', {
        source: { type: 'logistics.claim', id },
        idempotencyKey: `logistics.claim:${id}:${claim.version}`,
        partnerId: carrier.partner_id,
        date: localDate(ctx.now()),
        // Zararın karşılanması bir teslim ya da hizmet bedeli değildir; taslak KDV'siz açılır, finans gerekirse değiştirir.
        vatRate: 0,
        lines: [{ workId: id, description: DAMAGE[claim.kind]!({ number: order.number }), net: claim.recover_amount, withholdingCode: '' }],
        notes: sourceText('Hasar kaydı: {number}', { number: claim.number }),
      })
      const patch = { invoice_id: invoiceId, updated_at: ctx.now().toISOString() }
      const after = { ...claim, ...patch, version: await t.claims.updateVersioned({ id }, version, patch) }
      ctx.audit.resource('logistics.claim', id, claimChanges(claim, after))
      return toClaim(after)
    },
  }
  return [recharge]
}

export function claimLossQueryHandlers({ t }: LogisticsDeps) {
  const loss: QueryHandlerRegistration<{ id: string }, string | null> = {
    query: GetOrderClaimLoss,
    access: { permission: 'logistics.claim.read' },
    async handle({ id }) {
      const ids = [id, ...(await t.orders.find({ parent_id: id })).map((l) => l.id)]
      const claims = (await t.claims.select({ where: { order_id: { in: ids } } })).filter(accepted)
      return claims.length ? sumDecimals(claims.flatMap((c) => [c.agreed_amount, c.recover_amount && `-${c.recover_amount}`])) : null
    },
  }
  return [loss]
}
