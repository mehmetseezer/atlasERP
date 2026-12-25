/** Puantaj günleri ve çıkış süreleri. */
import { describe, expect, it } from 'vitest'
import { addDays, fillDays, monthEnd, monthStart, paidDays, type CalendarDay, type Leave } from '../../domain/calendar.ts'
import { Legal, tl, ZERO, type ParameterVersion } from '../../domain/legal.ts'
import { calculateTermination, noticeWeeks, seniority, type TerminationInput } from '../../domain/termination.ts'
import { parameterPack } from '../../infrastructure/parameter-pack.ts'

const legal = new Legal(parameterPack().parameters as unknown as ParameterVersion[], '2026-06-30')
function calendar(month: string): CalendarDay[] {
  const out: CalendarDay[] = []
  for (let date = monthStart(month); date <= monthEnd(month); date = addDays(date, 1)) out.push({ date, work: [0, 6].includes(new Date(date).getUTCDay()) ? 0 : 100, holiday: null })
  return out
}
const leave = (code: string, startDate: string, endDate: string): Leave => ({ code, isPaid: false, startDate, endDate, halfDay: false })
const fill = (month: string, leaves: Leave[], startDate = '2020-01-01', endDate: string | null = null, paySick = false) => fillDays(month, [{ startDate, endDate }], calendar(month), leaves, paySick)

describe('puantaj', () => {
  it('ay boyu çalışan, ay kaç gün olursa olsun 30 gündür', () => {
    for (const month of ['2026-01', '2026-02', '2026-04']) expect(paidDays(month, fill(month, []), 'fixed')).toBe(30)
  })

  it('5 gün ücretsiz izin 25 prim günü bırakır', () => {
    const d = fill('2026-04', [leave('UCRETSIZ', '2026-04-06', '2026-04-10')])
    expect([d.unpaidLeaveDays, d.missingDayCode, paidDays('2026-04', d, 'fixed')]).toEqual([5, '21', 25])
  })

  it('taban seçimi 31 günlük ayda eksik günü değiştirir', () => {
    const d = fill('2026-01', [leave('UCRETSIZ', '2026-01-05', '2026-01-05')])
    expect([paidDays('2026-01', d, 'fixed'), paidDays('2026-01', d, 'calendar')]).toEqual([29, 30])
  })

  it('ay içinde giren, takvim günü kadar sayılır; ay boyu izinli sıfırdır', () => {
    expect(paidDays('2026-01', fill('2026-01', [], '2026-01-16'), 'fixed')).toBe(16)
    expect(paidDays('2026-02', fill('2026-02', [leave('UCRETSIZ', '2026-01-01', '2026-03-31')]), 'fixed')).toBe(0)
  })

  it('raporun ilk iki günü işverence ödenebilir; iki ayrı neden birleşik kodla bildirilir', () => {
    const report = leave('RAPOR', '2026-04-06', '2026-04-10')
    expect([fill('2026-04', [report]).sickDays, fill('2026-04', [report], undefined, null, true).sickDays]).toEqual([5, 3])
    expect(fill('2026-04', [report, leave('UCRETSIZ', '2026-04-20', '2026-04-20')]).missingDayCode).toBe('12')
  })
})

describe('çıkış hesabı', () => {
  const input: TerminationInput = {
    hiredOn: '2022-04-01', lastDay: '2026-06-30', wage: tl('100000'), benefits: ZERO, severanceDue: true, noticeDue: true, unusedLeaveDays: '0',
    status: 'normal', priorTaxBase: ZERO, sgkRoom: ZERO,
  }

  it('ihbar süresi kıdem basamağından gelir', () => {
    const steps = legal.brackets('ihbar_sureleri')
    const weeks = (hired: string) => noticeWeeks(hired, '2026-06-30', steps)
    expect(['2026-02-01', '2025-12-31', '2024-12-31', '2023-06-30', '2022-04-01'].map(weeks)).toEqual([2, 4, 6, 8, 8])
  })

  it('kıdem tam yıl ve artan günden, tavanla hesaplanır; yalnızca damga kesilir', () => {
    expect(seniority(input.hiredOn, input.lastDay)).toMatchObject({ years: 4, days: 91 })
    const t = calculateTermination(legal, { ...input, noticeDue: false })
    // 64.948,77 × (4 + 91/365)
    expect(t.severance.toDecimalString()).toBe('275987.79')
    expect(t.tax.isZero()).toBe(true)
    expect(t.net).toEqual(t.severance.subtract(t.stamp))
  })

  it('bir yılı dolmayana kıdem hesaplanmaz', () => {
    expect(() => calculateTermination(legal, { ...input, hiredOn: '2025-07-02' })).toThrow(/en az bir yıl/)
  })

  it('izin ücretinden kesilen prim ayın kalan tavanını aşmaz', () => {
    const t = calculateTermination(legal, { ...input, severanceDue: false, noticeDue: false, unusedLeaveDays: '15', sgkRoom: tl('20000') })
    expect([t.leavePay, t.sgkBase, t.sgk].map((m) => m.toDecimalString())).toEqual(['50000.00', '20000.00', '3000.00'])
  })
})
