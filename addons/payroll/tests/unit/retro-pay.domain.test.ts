/** Fark bordrosu ve kıdem karşılığı hesabı (ADR-0052) */
import { describe, expect, it } from 'vitest'
import { Legal, tl, ZERO } from '../../domain/legal.ts'
import { retroMonth } from '../../domain/retro-pay.ts'
import { centerChanges, provisionOf } from '../../domain/severance-provision.ts'
import { calculateSlip, type SlipInput } from '../../domain/slip.ts'

const legal = new Legal(
  Object.entries({ asgari_ucret_brut: '33030', sgk_tavan_katsayi: '9', sgk_isci_orani: '14', sgk_isveren_orani: '21.75', issizlik_isci: '1', issizlik_isveren: '2', gv_dilimleri: '190000:15; *:20', damga_orani: '7.59' }).map(([name, value]) => ({ name, value, validFrom: '2026-01-01', validTo: null })),
  '2026-01-01'
)
const texts = (o: object) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, (v as { toDecimalString(): string }).toDecimalString()]))
const month = { oldWage: tl('100000'), newWage: tl('110000'), paid: tl('104000'), settled: ZERO, days: 30, status: 'normal', sgkUsed: tl('104000') } as const

describe('fark bordrosu', () => {
  it('ücrete bağlı kalemler oranla büyür, prim ayın oranıyla bulunur', () => {
    expect(texts(retroMonth(legal, month))).toEqual({ gross: '10400.00', sgkBase: '10400.00', sgkEmployee: '1456.00', unemploymentEmployee: '104.00', sgkEmployer: '2262.00', unemploymentEmployer: '208.00' })
  })
  it('ayın tavanında kalan boşluk kadar prim alınır; verilmiş fark ikinci kez ödenmez', () => {
    expect(texts(retroMonth(legal, { ...month, sgkUsed: tl('297000') }))).toMatchObject({ gross: '10400.00', sgkBase: '270.00' })
    expect(texts(retroMonth(legal, { ...month, settled: tl('10400') }))).toMatchObject({ gross: '0.00', sgkBase: '0.00' })
    expect(texts(retroMonth(legal, { ...month, newWage: tl('90000') }))).toMatchObject({ gross: '0.00' })
  })
  it('bordroda fark ayın prim matrahına girmez, vergisi ödendiği ayda kesilir', () => {
    const base: SlipInput = {
      days: 30, workedDays: 22, status: 'normal', sgkUsed: ZERO, disability: null, wage: { type: 'gross', monthly: tl('110000') }, monthlyHours: 225, overtimeHours: null, excessHours: null, holidayWorkDays: null,
      earnings: [], deductions: [], besRate: null, advances: [], garnishments: [], incentive: null, year: { prior: ZERO, minimumPrior: ZERO }, insurance: { yearlyLimit: ZERO, used: ZERO },
    }
    const r = retroMonth(legal, month)
    const plain = calculateSlip(legal, base)
    const slip = calculateSlip(legal, { ...base, retro: [{ id: 'x', number: 'FB-1', ...r }] })
    expect(slip.sgkBase.equals(plain.sgkBase)).toBe(true)
    expect(slip.gross.subtract(plain.gross).toDecimalString()).toBe('10400.00')
    expect(slip.taxBase.subtract(plain.taxBase).toDecimalString()).toBe('8840.00')
    expect(slip.sgkEmployee.subtract(plain.sgkEmployee).toDecimalString()).toBe('1456.00')
    // 8.840 × %15 gelir vergisi, 10.400 × binde 7,59 damga vergisi
    expect(slip.net.subtract(plain.net).toDecimalString()).toBe('7435.06')
    expect(slip.lines.find((l) => l.code === 'FARK')).toMatchObject({ kind: 'earning', sourceId: 'x' })
  })
})

describe('kıdem karşılığı', () => {
  it('yükten ayrılma tahmini düşülür', () => {
    expect(provisionOf(tl('129897.54'), '10').toDecimalString()).toBe('116907.79')
    expect(provisionOf(tl('100'), '0').toDecimalString()).toBe('100.00')
  })
  it('masraf merkezi değiştiren ve ayrılan personelin karşılığı farkla taşınır', () => {
    const changes = centerChanges([{ costCenter: 'A', provision: '100' }, { costCenter: 'A', provision: '40' }, { costCenter: 'C', provision: '5' }], [{ costCenter: 'B', provision: '110' }, { costCenter: 'C', provision: '5' }])
    expect(changes.map((c) => [c.costCenter, c.change.toDecimalString()])).toEqual([['A', '-140.00'], ['B', '110.00']])
  })
})
