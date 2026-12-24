import { describe, expect, it } from 'vitest'
import { ACCOUNT_CODE, chartTemplate, costSetIssue, levelOf, parentCodeOf } from '../../domain/chart.ts'
import { balanceIssues } from '../../domain/entry.ts'
import { monthsOf, periodName, periodStart } from '../../domain/periods.ts'

describe('Tek Düzen Hesap Planı', () => {
  const chart = chartTemplate()
  const by = new Map(chart.map((a) => [a.code, a]))

  it('tebliğdeki 271 ana hesap yüklenir; üst hesap her zaman önce gelir', () => {
    expect(chart.filter((a) => a.level === 3)).toHaveLength(271)
    const seen = new Set<string>()
    for (const a of chart) {
      if (a.parentCode) expect(seen.has(a.parentCode), a.code).toBe(true)
      expect(a.isPostable, a.code).toBe(a.level === 3)
      seen.add(a.code)
    }
    expect(by.get('120')).toMatchObject({ name: 'Alıcılar', requiresPartner: true })
  })
  it('tür ve normal bakiye: düzenleyici, gelir, gider ve yansıtma hesapları', () => {
    const cases: Array<[string, string, string]> = [
      ['100', 'asset', 'debit'],
      ['103', 'asset', 'credit'],
      ['257', 'asset', 'credit'],
      ['320', 'liability', 'credit'],
      ['322', 'liability', 'debit'],
      ['500', 'equity', 'credit'],
      ['501', 'equity', 'debit'],
      ['580', 'equity', 'debit'],
      ['600', 'income', 'credit'],
      ['610', 'expense', 'debit'],
      ['621', 'expense', 'debit'],
      ['646', 'income', 'credit'],
      ['656', 'expense', 'debit'],
      ['658', 'expense', 'debit'],
      ['690', 'income', 'credit'],
      ['691', 'expense', 'debit'],
      ['770', 'cost', 'debit'],
      ['771', 'cost', 'credit'],
      ['798', 'cost', 'credit'],
      ['791', 'cost', 'debit'],
    ]
    for (const [code, type, normalBalance] of cases)
      expect(by.get(code), code).toMatchObject({ type, normalBalance })
  })
  it('kod biçimi, seviye ve üst hesap', () => {
    for (const ok of ['90', '900', '120.01', '120.01.0001']) expect(ACCOUNT_CODE.test(ok), ok).toBe(true)
    for (const bad of ['1', '1200', '12.01', '120.', '120..1', '120.A']) expect(ACCOUNT_CODE.test(bad), bad).toBe(false)
    expect([levelOf('1'), levelOf('12'), levelOf('120'), levelOf('120.01.0001')]).toEqual([1, 2, 3, 5])
    expect([parentCodeOf('1'), parentCodeOf('120'), parentCodeOf('120.01.0001')]).toEqual([null, '12', '120.01'])
  })
  it('7/A yılında 79 grubu, 7/B yılında diğer maliyet hesapları kapalıdır', () => {
    expect(costSetIssue('770.01', '7A')).toBeUndefined()
    expect(costSetIssue('790', '7A')).toMatch(/7\/A/)
    expect(costSetIssue('790', '7B')).toBeUndefined()
    expect(costSetIssue('770', '7B')).toMatch(/7\/B/)
    expect(costSetIssue('600', '7B')).toBeUndefined()
  })
})

describe('Fiş dengesi', () => {
  const line = (debit: string, credit: string) => ({ debit, credit })
  it('borç 100, alacak 99,99: eksik taraftaki satır gösterilir', () => {
    expect(balanceIssues([line('100.00', '0.00'), line('0.00', '99.99')])).toEqual([
      { path: 'lines.1.credit', message: 'fiş dengesiz: alacak tarafı 0,01 eksik' },
      { path: 'lines', message: 'borç 100,00, alacak 99,99; fark 0,01' },
    ])
  })
  it('borç eksikse son borç satırı gösterilir; dengeli fişte sorun yok', () => {
    const lines = [line('60.00', '0.00'), line('30.00', '0.00'), line('0.00', '100.00')]
    expect(balanceIssues(lines)[0]).toEqual({ path: 'lines.1.debit', message: 'fiş dengesiz: borç tarafı 10,00 eksik' })
    expect(balanceIssues([line('0.10', '0.00'), line('0.20', '0.00'), line('0.00', '0.30')])).toEqual([])
    expect(balanceIssues([line('1.00', '0.00')])[0]!.message).toMatch(/en az iki satır/)
  })
})

describe('Dönemler', () => {
  it('12 aylık dönem; artık yılda şubat 29 gün', () => {
    expect(monthsOf(2028)[1]).toEqual({ month: 2, startDate: '2028-02-01', endDate: '2028-02-29' })
    expect(monthsOf(2026)).toHaveLength(12)
    expect([periodStart('2026-03-15'), periodName('2026-03-15')]).toEqual(['2026-03-01', 'Mart 2026'])
  })
})
