import { Money } from '@atlas/kernel'
import { describe, expect, it } from 'vitest'
import { cashFlow, flowPeriods } from '../../domain/cash-flow.ts'

const tl = (v: string) => Money.parse(v, 'TRY')

describe('nakit akış', () => {
  it('haftalar pazar, aylar ayın son günü biter', () => {
    expect(flowPeriods('2026-12-23', 'week', 2)).toEqual([
      { from: '2026-12-23', to: '2026-12-27' },
      { from: '2026-12-28', to: '2027-01-03' },
    ])
    expect(flowPeriods('2026-12-27', 'week', 1)).toEqual([{ from: '2026-12-27', to: '2026-12-27' }])
    expect(flowPeriods('2027-01-31', 'month', 2)).toEqual([
      { from: '2027-01-31', to: '2027-01-31' },
      { from: '2027-02-01', to: '2027-02-28' },
    ])
  })

  it('bakiye dönemden döneme taşınır; geciken isteğe bağlı, ufuk dışı ayrı toplanır', () => {
    const periods = flowPeriods('2026-12-23', 'week', 2)
    const items = [
      { kind: 'receivables' as const, dueDate: '2026-12-01', amount: tl('100') },
      { kind: 'receivables' as const, dueDate: '2026-12-27', amount: tl('50') },
      { kind: 'payables' as const, dueDate: '2026-12-28', amount: tl('400') },
      { kind: 'instruments_in' as const, dueDate: '2027-02-01', amount: tl('10') },
    ]
    const all = cashFlow(tl('200'), periods, items, true)
    expect(all.periods.map((p) => p.closing.toDecimalString())).toEqual(['350.00', '-50.00'])
    expect(all.overdue.receivables.toDecimalString()).toBe('100.00')
    expect(all.later.instruments_in.toDecimalString()).toBe('10.00')
    expect(cashFlow(tl('200'), periods, items, false).periods.map((p) => p.closing.toDecimalString())).toEqual(['250.00', '-150.00'])
  })
})
