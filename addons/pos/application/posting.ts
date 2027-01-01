/**
 * Kapanan vardiyanın finans ve stok aktarımı (Modül Kitapçığı pos, iş kuralları 3 ve 7). Arka planda, tek transaction'da:
 * toplu fatura taslağı, yönteme göre tahsilat, kasa hareketleri, kasa farkı ve ertelenmiş stok birlikte yazılır ya da
 * hiçbiri yazılmaz. Hata vardiyada görünür ve yeniden denenir.
 */
import { AtlasError, ConcurrencyError, InfrastructureError, ValidationError, sourceText } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration } from '@atlas/sdk'
import { ShiftClosedV1 } from '../contracts/index.ts'
import { ZERO, money, text } from '../domain/money.ts'
import { invoiceNets, ratePercent } from '../domain/pricing.ts'
import { alert } from './alerts.ts'
import type { ReceiptLineRow } from './detail-rows.ts'
import { RECORD, SHIFT_RESOURCE, type PosDeps, type StockOrder } from './deps.ts'
import type { ReceiptRow } from './receipt.ts'
import { linesOf } from './receipt-store.ts'
import { loadSettings } from './settings.ts'
import { countedReceipts } from './shift-count.ts'

export const PostShiftJob = defineJob<{ shiftId: string }>('pos.post-shift')
const PostShift = defineCommand<{ shiftId: string }, void>('pos.post-shift.v1')
const RecordPostingError = defineCommand<{ shiftId: string; message: string }, void>('pos.record-posting-error.v1')

type Sold = ReceiptRow & { readonly lines: ReceiptLineRow[] }

/** KDV oranına göre satırlar; matrah + KDV kasadan geçen tutarı tutar. */
export function invoiceLines(receipts: readonly Sold[], label: string): Array<{ description: string; net: string; taxId: string }> {
  const groups = new Map<string, { rate: string; taxId: string; total: ReturnType<typeof money> }>()
  for (const l of receipts.flatMap((r) => r.lines)) {
    const key = `${l.tax_rate}|${l.tax_id}`
    const g = groups.get(key) ?? { rate: l.tax_rate, taxId: l.tax_id, total: ZERO }
    groups.set(key, { ...g, total: g.total.add(money(l.total)) })
  }
  return [...groups.values()]
    .filter((g) => !g.total.isZero())
    .flatMap((g) => invoiceNets(text(g.total), g.rate).map((net) => ({ description: sourceText('{label} (KDV {rate})', { label, rate: ratePercent(g.rate) }), net, taxId: g.taxId })))
}

/** Aynı ürün, birim ve lot tek satırda toplanır. */
function stockLines(receipts: readonly Sold[]): StockOrder['lines'] {
  const groups = new Map<string, { id: string; variantId: string; uomCode: string; qty: number; lots: Array<{ code: string; qty: string }> }>()
  for (const l of receipts.flatMap((r) => r.lines)) {
    const key = `${l.variant_id}|${l.uom_code}`
    const g = groups.get(key) ?? { id: l.id, variantId: l.variant_id, uomCode: l.uom_code, qty: 0, lots: [] }
    g.qty += Math.round(Number(l.qty) * 1000)
    g.lots.push(...(JSON.parse(l.lots) as Array<{ code: string; qty: string }>))
    groups.set(key, g)
  }
  return [...groups.values()].map((g) => ({ ...g, qty: `${Math.trunc(g.qty / 1000)}.${String(g.qty % 1000).padStart(3, '0')}` }))
}

export function postingHandlers(deps: PosDeps) {
  const { t, s } = deps
  const post: CommandHandlerRegistration<{ shiftId: string }, void> = {
    command: PostShift,
    access: RECORD,
    async handle({ shiftId }, ctx) {
      const shift = await t.shifts.lockForUpdate({ id: shiftId })
      if (!shift || shift.status !== 'closing') return
      const [register, store] = [(await t.registers.findOne({ id: shift.register_id }))!, (await t.stores.findOne({ id: shift.store_id }))!]
      const date = localDate(new Date(shift.closed_at))
      const receipts: Sold[] = []
      for (const r of await countedReceipts(t, shift.id)) receipts.push({ ...r, lines: await linesOf(t, r.id) })
      const of = (kind: string) => receipts.filter((r) => r.kind === kind)
      const { postInvoice } = await loadSettings(t.settings)

      for (const [kind, isReturn] of [['sale', false], ['return', true]] as const) {
        const lines = stockLines(of(kind).filter((r) => r.stock_moved !== 1))
        if (!lines.length) continue
        const order: StockOrder = { source: { type: 'pos.shift', id: shift.id, no: shift.number }, warehouseId: store.warehouse_id, partnerId: store.customer_id, date, allowNegative: true, complete: true, lines }
        await (isReturn ? s.takeBack(order) : s.deliver(order))
      }

      const invoice = async (kind: 'sale' | 'return') => {
        const lines = invoiceLines(of(kind), kind === 'sale' ? sourceText('Perakende satış') : sourceText('Perakende iade'))
        return lines.length ? s.invoice({ shiftId: shift.id, number: shift.number, partnerId: store.customer_id, date, isReturn: kind === 'return', lines }, postInvoice) : null
      }
      const invoice_id = await invoice('sale')
      const return_invoice_id = await invoice('return')

      for (const [total, account] of [[shift.cash_total, { cashboxId: register.cashbox_id }], [shift.card_total, { bankAccountId: register.card_account_id }]] as const) {
        const net = money(total)
        if (net.isZero()) continue
        await s.payment({ ...account, direction: net.isNegative() ? 'out' : 'in', amount: text(net.isNegative() ? net.negate() : net), date, partnerId: store.customer_id, shiftId: shift.id, number: shift.number })
      }
      for (const m of await t.cashMoves.find({ shift_id: shift.id }, { orderBy: [['created_at', 'asc']] }))
        await s.cashEntry({ direction: m.direction, amount: m.amount, date, cashboxId: register.cashbox_id, description: `${shift.number} · ${m.reason}` })
      const difference = money(shift.difference)
      if (!difference.isZero())
        await s.cashEntry({
          direction: difference.isNegative() ? 'out' : 'in',
          amount: text(difference.isNegative() ? difference.negate() : difference),
          date,
          cashboxId: register.cashbox_id,
          purpose: difference.isNegative() ? 'cash_shortage' : 'cash_surplus',
          description: sourceText('{number} · kasa {isNegative}', { number: shift.number, isNegative: difference.isNegative() ? sourceText('noksanı') : sourceText('fazlası') }),
        })

      await t.shifts.updateVersioned({ id: shift.id }, shift.version, { status: 'closed', post_error: '', invoice_id, return_invoice_id, updated_at: ctx.now().toISOString() })
      ctx.audit.resource(SHIFT_RESOURCE, shift.id, { status: { before: 'closing', after: 'closed' } })
      ctx.publish(
        ShiftClosedV1,
        {
          shiftId: shift.id,
          number: shift.number,
          storeId: shift.store_id,
          registerId: shift.register_id,
          cashierId: shift.cashier_id,
          closedOn: date,
          salesTotal: shift.sales_total ?? '0.00',
          returnTotal: shift.return_total ?? '0.00',
          cashTotal: shift.cash_total ?? '0.00',
          cardTotal: shift.card_total ?? '0.00',
          difference: shift.difference ?? '0.00',
        },
        { aggregateId: shift.id }
      )
    },
  }
  const recordError: CommandHandlerRegistration<{ shiftId: string; message: string }, void> = {
    command: RecordPostingError,
    access: RECORD,
    async handle({ shiftId, message }, ctx) {
      const shift = await t.shifts.lockForUpdate({ id: shiftId })
      if (shift?.status !== 'closing') return
      await t.shifts.update({ id: shiftId }, { post_error: message.slice(0, 1000), updated_at: ctx.now().toISOString() })
      const store = (await t.stores.findOne({ id: shift.store_id }))!
      await alert(ctx, [store.manager_id ?? shift.cashier_id], {
        kind: 'pos.shift-posting-failed',
        title: sourceText('{number} finansa aktarılamadı', { number: shift.number }),
        body: sourceText('{message} Düzelttikten sonra vardiya kaydından yeniden deneyin.', { message }),
        link: `/pos/shifts/${shiftId}`,
      })
    },
  }
  const job: JobRegistration<{ shiftId: string }> = {
    job: PostShiftJob,
    async handle({ shiftId }, ctx) {
      try {
        await ctx.commands.dispatch(PostShift, { shiftId })
      } catch (error) {
        // İş kuralı hatası yeniden denemekle düzelmez; kullanıcıya gösterilir. Diğer hatayı iş kuyruğu yeniden dener.
        if (!(error instanceof AtlasError) || error instanceof InfrastructureError || error instanceof ConcurrencyError) throw error
        const issues = error instanceof ValidationError ? error.issues.map((i) => i.message).join('; ') : ''
        await ctx.commands.dispatch(RecordPostingError, { shiftId, message: issues ? `${error.message}: ${issues}` : error.message })
      }
    },
  }
  return { commands: [post, recordError], job }
}
