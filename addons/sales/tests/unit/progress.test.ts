import { describe, expect, it } from 'vitest'
import { isLateOrder, orderSignals, orderStages, quotationSignals, quotationStages, winRate, type OrderFacts, type QuotationFacts } from '../../domain/progress.ts'

const order = (over: Partial<OrderFacts> = {}): OrderFacts => ({
  status: 'confirmed',
  deliveryStatus: 'none',
  dueDate: '2026-03-10',
  today: '2026-03-05',
  productLines: 1,
  submitted: false,
  canConfirm: false,
  customerBlocked: false,
  overLimit: false,
  customerOverdue: false,
  shortLines: 0,
  transfer: 'ready',
  invoiceable: false,
  hasDraftInvoice: false,
  invoiceStatus: 'none',
  unpaid: 'none',
  ...over,
})
const codes = (over: Partial<OrderFacts>) => orderSignals(order(over)).map((s) => s.code)
const states = (rows: ReadonlyArray<{ id: string; state: string }>) => rows.map((r) => `${r.id}:${r.state}`)

describe('siparişin sıradaki işi', () => {
  it('taslakta temsilciye göndermeyi, onay yetkisi olana onaylamayı gösterir', () => {
    const draft = { status: 'draft' } as const
    expect(codes({ ...draft, productLines: 0, overLimit: true })).toEqual(['lines-missing'])
    expect(codes(draft)).toEqual(['ready-to-submit'])
    expect(codes({ ...draft, submitted: true })).toEqual(['waiting-confirmation'])
    expect(codes({ ...draft, submitted: true, canConfirm: true })).toEqual(['ready-to-confirm'])
    expect(codes({ ...draft, overLimit: true, customerOverdue: true, shortLines: 2 })).toEqual(['over-limit', 'customer-overdue', 'stock-short', 'ready-to-submit'])
    expect(codes({ ...draft, customerBlocked: true, canConfirm: true })).toEqual(['customer-blocked'])
  })
  it('onaydan sonra gecikme, sevk, fatura ve tahsilat sırayla gelir', () => {
    expect(codes({})).toEqual(['delivery-ready'])
    expect(codes({ today: '2026-03-11', transfer: 'waiting' })).toEqual(['delivery-late', 'delivery-waiting-stock'])
    expect(codes({ dueDate: '', transfer: 'none' })).toEqual(['delivery-missing', 'delivery-date-missing'])
    expect(codes({ deliveryStatus: 'full', invoiceable: true, today: '2026-04-01' })).toEqual(['ready-to-invoice'])
    expect(codes({ deliveryStatus: 'full', invoiceable: true, hasDraftInvoice: true })).toEqual(['invoice-draft'])
    expect(codes({ status: 'done', deliveryStatus: 'full', invoiceStatus: 'full', unpaid: 'overdue' })).toEqual(['payment-overdue'])
    expect(codes({ status: 'cancelled' })).toEqual([])
  })
  it('teslim günü gecikme sayılmaz, ertesi gün sayılır', () => {
    const o = { status: 'confirmed', deliveryStatus: 'partial', dueDate: '2026-03-10' }
    expect(isLateOrder(o, '2026-03-10')).toBe(false)
    expect(isLateOrder(o, '2026-03-11')).toBe(true)
    expect(isLateOrder({ ...o, deliveryStatus: 'full' }, '2026-03-11')).toBe(false)
    expect(isLateOrder({ ...o, dueDate: '' }, '2026-03-11')).toBe(false)
  })
  it('aşamalar: tahsilat yalnızca faturaları görene çıkar, iptalde aşama yoktur', () => {
    expect(states(orderStages(order()))).toEqual(['draft:done', 'approval:done', 'delivery:current', 'invoice:todo', 'payment:todo'])
    expect(states(orderStages(order({ status: 'draft', unpaid: null })))).toEqual(['draft:current', 'approval:todo', 'delivery:todo', 'invoice:todo'])
    expect(states(orderStages(order({ status: 'done', deliveryStatus: 'full', invoiceStatus: 'full' }))).every((s) => s.endsWith(':done'))).toBe(true)
    expect(orderStages(order({ status: 'cancelled' }))).toEqual([])
  })
})

describe('teklifin sıradaki işi', () => {
  const quote = (over: Partial<QuotationFacts> = {}) =>
    quotationSignals({ status: 'sent', productLines: 1, shortLines: 0, validUntil: '2026-04-01', followUpDate: '2026-03-08', today: '2026-03-05', soon: '2026-03-08', hasOrder: false, ...over }).map((s) => s.code)
  it('gönderilen teklif takipsiz kalmaz', () => {
    expect(quote({ status: 'draft' })).toEqual(['ready-to-send'])
    expect(quote()).toEqual(['follow-up-planned'])
    expect(quote({ followUpDate: '2026-03-05' })).toEqual(['follow-up-due'])
    expect(quote({ followUpDate: '', validUntil: '2026-03-07' })).toEqual(['expires-soon', 'follow-up-missing'])
    expect(quote({ status: 'won' })).toEqual(['order-missing'])
    expect(quote({ status: 'won', hasOrder: true })).toEqual([])
    expect(quote({ status: 'lost' })).toEqual([])
  })
  it('aşamalar ve kazanma oranı', () => {
    expect(states(quotationStages({ status: 'won', hasOrder: false }))).toEqual(['draft:done', 'sent:done', 'decision:done', 'order:current'])
    expect(states(quotationStages({ status: 'lost', hasOrder: false }))).toEqual(['draft:done', 'sent:done', 'decision:done'])
    expect(winRate(1, 1, 1)).toBe(33)
    expect(winRate(0, 0, 0)).toBeNull()
  })
})
