/** Bordro hesabı; mevzuat değerleri hazır parametre paketinden okunur, beklenen tutarlar elle hesaplandı. */
import { ratio, type Money } from '@atlas/kernel'
import { describe, expect, it } from 'vitest'
import { Legal, monthlyTax, parameterIssue, sum, tariffTax, tl, ZERO, type ParameterVersion } from '../../domain/legal.ts'
import { calculateSlip, garnish, minimumTaxBase, type Garnishment, type SlipInput } from '../../domain/slip.ts'
import { parameterPack } from '../../infrastructure/parameter-pack.ts'

const versions = parameterPack().parameters as unknown as ParameterVersion[]
const legal = new Legal(versions, '2026-12-31')
const base: SlipInput = {
  days: 30, workedDays: 22, status: 'normal', sgkUsed: ZERO, disability: null, wage: { type: 'gross', monthly: tl('33030') }, monthlyHours: 225,
  overtimeHours: null, excessHours: null, holidayWorkDays: null, earnings: [], deductions: [], besRate: null, advances: [], garnishments: [],
  incentive: null, year: { prior: ZERO, minimumPrior: ZERO }, insurance: { yearlyLimit: ZERO, used: ZERO },
}
const slip = (x: Partial<SlipInput> = {}) => calculateSlip(legal, { ...base, ...x })
const gross = (amount: string) => ({ type: 'gross', monthly: tl(amount) }) as const
const text = (m: Money) => m.toDecimalString()

describe('bordro hesabı', () => {
  it('asgari ücretlinin gelir ve damga vergisi istisnayla sıfırlanır', () => {
    const s = slip()
    expect([s.sgkEmployee, s.unemploymentEmployee, s.net].map(text)).toEqual(['4624.20', '330.30', '28075.50'])
    expect(s.tax).toEqual(s.taxExemption)
    expect(s.stamp).toEqual(s.stampExemption)
    expect(text(s.employerCost)).toBe('40874.63')
  })

  it('asgari ücretli yıl boyunca aynı neti alır; istisna dilimle birlikte büyür', () => {
    const month = minimumTaxBase(legal)
    const months = Array.from({ length: 12 }, (_, i) => sum(Array.from({ length: i }, () => month)))
    const slips = months.map((prior) => slip({ year: { prior, minimumPrior: prior } }))
    expect(new Set(slips.map((s) => text(s.net)))).toEqual(new Set(['28075.50']))
    expect(text(slips[6]!.taxExemption)).toBe('4537.75')
    expect(text(slips[11]!.taxExemption)).toBe('5615.10')
  })

  it('dilim geçilen ayın vergisi iki orandan bulunur; aylar toplamı yıllık vergiyi verir', () => {
    const tariff = legal.brackets('gv_dilimleri')
    expect(text(monthlyTax(tl('170000'), tl('85000'), tariff))).toBe('16000.00')
    let prior = ZERO
    let total = ZERO
    for (let i = 0; i < 12; i++) {
      total = total.add(monthlyTax(prior, tl('85000.37'), tariff))
      prior = prior.add(tl('85000.37'))
    }
    expect(total).toEqual(tariffTax(prior, tariff))
  })

  it('prim tavanı aşan kazançtan prim kesilmez', () => {
    const s = slip({ wage: gross('400000') })
    expect([s.sgkBase, s.sgkEmployee].map(text)).toEqual(['297270.00', '41617.80'])
  })

  it('net ücret anlaşması kuruşuna kadar tutar', () => {
    for (const net of ['28075.50', '35000', '50000.01', '87654.32', '250000', '600000']) {
      for (const prior of ['0', '185000', '1490000']) {
        const s = slip({ wage: { type: 'net', monthly: tl(net) }, year: { prior: tl(prior), minimumPrior: ZERO } })
        expect(text(s.net), `${net} / ${prior}`).toBe(text(tl(net)))
      }
    }
  })

  it('fazla mesai saat ücretinin yüzde 150’sidir', () => {
    const line = slip({ wage: gross('45000'), overtimeHours: '10' }).lines.find((l) => l.code === 'FAZLAMESAI')
    expect(text(line!.amount)).toBe('3000.00')
  })

  it('eksik gün ücreti, matrahı ve tavanı orantılar', () => {
    const s = slip({ days: 25, wage: gross('60000') })
    expect([s.gross, s.sgkBase].map(text)).toEqual(['50000.00', '50000.00'])
  })

  it('teşvik puanı işveren payından düşer', () => {
    expect(text(slip({ incentive: { method: 'points', rate: '5', base: 'actual' } }).incentiveAmount)).toBe('1651.50')
  })

  it('nafaka önce gelir, icralar toplamda netin dörtte birini aşmaz', () => {
    const item = (id: string, kind: Garnishment['kind'], priority: number, due: string): Garnishment => ({ id, kind, fileNo: id, priority, due: tl(due), rate: null })
    const out = garnish(tl('40000'), [item('b', 'execution', 2, '5000'), item('a', 'execution', 1, '8000'), item('n', 'alimony', 9, '12000')], ratio(1, 4))
    expect(out.map((g) => [g.item.id, text(g.amount)])).toEqual([['n', '12000.00'], ['a', '8000.00'], ['b', '2000.00']])
  })

  it('avans kalan ücreti aşmaz; diğer kesintiler aşarsa hesap durur', () => {
    const s = slip({ advances: [{ id: 'a', number: 'AV-1', installment: tl('90000') }] })
    expect([s.payable, s.deductions].map(text)).toEqual(['0.00', '28075.50'])
    const deduction = { code: 'K', name: 'K', itemId: null, sourceId: null, amount: tl('28075.51'), relief: null }
    expect(() => slip({ deductions: [deduction] })).toThrow(/aşıyor/)
  })
})

describe('mevzuat parametreleri', () => {
  it('pakette her değer kendi türüne uyar', () => {
    for (const v of versions) expect(parameterIssue(v.name as never, v.value), v.name).toBeUndefined()
  })

  it('tarihi gelmemiş ya da bitmiş değer kullanılmaz', () => {
    const next = new Legal(versions, '2027-01-31')
    expect(text(next.money('asgari_ucret_brut'))).toBe('42966.00')
    const later = new Legal(versions, '2028-01-31')
    expect(later.missing(['gv_dilimleri', 'kidem_tavani', 'damga_orani'])).toEqual(['gv_dilimleri', 'kidem_tavani'])
    expect(() => later.text('gv_dilimleri')).toThrow(/2028-01-31/)
  })
})
