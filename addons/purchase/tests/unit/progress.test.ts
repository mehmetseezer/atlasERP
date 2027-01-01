import { describe, expect, it } from 'vitest'
import { changePercent, isLateOrder, orderSignals, orderStages, requestProgress, rfqSignals, type OrderFacts, type RfqFacts } from '../../domain/progress.ts'

const facts = (over: Partial<OrderFacts> = {}): OrderFacts => ({
  status: 'confirmed',
  receiptStatus: 'none',
  billStatus: 'none',
  dueDate: '2026-06-10',
  today: '2026-06-01',
  lineCount: 1,
  canConfirm: true,
  supplierBlocked: false,
  risenLines: 0,
  cheaperLines: 0,
  sent: true,
  acknowledged: true,
  ackOverdue: false,
  receiptOrder: 'open',
  openMismatches: 0,
  billable: false,
  hasDraftBill: false,
  unpaid: 'none',
  ...over,
})
const codes = (over: Partial<OrderFacts>) => orderSignals(facts(over)).map((s) => s.code)
const stage = (over: Partial<OrderFacts>) => orderStages(facts(over)).find((s) => s.state === 'current')?.id

describe('siparişin aşamaları ve konuları', () => {
  it('taslakta fiyat artışı ve ucuz tedarikçi onaydan önce söylenir; bloke tedarikçi onaya çağrılmaz', () => {
    expect(codes({ status: 'draft', lineCount: 0 })).toEqual(['lines-missing'])
    expect(codes({ status: 'draft', risenLines: 1, cheaperLines: 2 })).toEqual(['price-risen', 'cheaper-supplier', 'ready-to-confirm'])
    expect(codes({ status: 'draft', supplierBlocked: true })).toEqual(['supplier-blocked'])
  })
  it('onaylanan sipariş önce tedarikçiye gider, sonra teyit, sonra mal beklenir', () => {
    expect(codes({ sent: false, acknowledged: false })).toEqual(['not-sent'])
    expect(orderSignals(facts({ acknowledged: false, ackOverdue: true }))).toEqual([{ code: 'ack-missing', tone: 'warning' }])
    expect(codes({})).toEqual(['receipt-waiting'])
    expect(codes({ today: '2026-06-11' })).toEqual(['receipt-late'])
    expect(codes({ receiptStatus: 'full', today: '2026-06-11', billable: true, openMismatches: 1 })).toEqual(['mismatch-open', 'ready-to-bill'])
  })
  it('mal gelmeye başladıysa teyit beklenmez; fatura görülemiyorsa ödeme aşaması yoktur', () => {
    expect(stage({ acknowledged: false })).toBe('supplier')
    expect(stage({ acknowledged: false, receiptStatus: 'partial' })).toBe('receipt')
    expect(stage({ receiptStatus: 'full', billStatus: 'full', unpaid: 'open' })).toBe('payment')
    expect(orderStages(facts({ unpaid: null })).map((s) => s.id)).not.toContain('payment')
    expect(orderStages(facts({ status: 'cancelled' }))).toEqual([])
  })
  it('gecikme yalnızca malı tamamlanmamış onaylı siparişte sayılır', () => {
    const o = { status: 'confirmed', receiptStatus: 'partial', dueDate: '2026-06-10' }
    expect(isLateOrder(o, '2026-06-11')).toBe(true)
    expect(isLateOrder(o, '2026-06-10')).toBe(false)
    expect(isLateOrder({ ...o, receiptStatus: 'full' }, '2026-06-11')).toBe(false)
    expect(isLateOrder({ ...o, dueDate: '' }, '2026-06-11')).toBe(false)
  })
  it('fiyat değişimi yüzdesi', () => {
    expect(changePercent('110', '100')).toBe(10)
    expect(changePercent('95.6', '100')).toBe(-4.4)
    expect(changePercent('10', '0')).toBeNull()
  })
})

describe('teklif isteği ve talep', () => {
  const rfq = (over: Partial<RfqFacts>) => rfqSignals({ status: 'sent', deadline: '2026-06-10', today: '2026-06-01', asked: 3, received: 0, draftOrders: 0, ...over }).map((s) => s.code)
  it('teklif isteğinin sıradaki işi', () => {
    expect(rfq({ status: 'draft' })).toEqual(['ready-to-send'])
    expect(rfq({})).toEqual(['bids-waiting'])
    expect(rfq({ status: 'bids_received', received: 2, today: '2026-06-11' })).toEqual(['deadline-passed', 'ready-to-award'])
    expect(rfq({ status: 'awarded', draftOrders: 1 })).toEqual(['orders-open'])
  })
  it('talep eden malının nerede olduğunu görür', () => {
    const at = (status: string, qtyReceived = '0') => requestProgress({ inRfq: true, order: { status, qtyOrdered: '10', qtyReceived } })
    expect([requestProgress({ inRfq: false }), requestProgress({ inRfq: true }), at('draft'), at('confirmed'), at('confirmed', '4'), at('done', '10')]).toEqual(['open', 'rfq', 'draft', 'ordered', 'partial', 'received'])
  })
})
