import { Money } from '@atlas/kernel'
import { describe, expect, it } from 'vitest'
import { readAmount, readDate, readTable, personFinder, personColumn } from '../../application/entry-table.ts'
import { tl, ZERO } from '../../domain/legal.ts'
import { changesBetween, isNotable, nextMonth, previousMonth, raisedWage, recurringAmount, runsIn, type ReviewSlip } from '../../domain/monthly-work.ts'

const text = (m: Money) => m.toDecimalString()

describe('ayın işi', () => {
  it('sürekli kalem hesap biçimine göre bulunur, ücret günü yoksa sıfırdır', () => {
    expect(text(recurringAmount('3000', 'fixed', { sgk: 12, worked: 9 }))).toBe('3000.00')
    expect(text(recurringAmount('3000', 'days', { sgk: 25, worked: 20 }))).toBe('2500.00')
    expect(text(recurringAmount('150.50', 'worked', { sgk: 30, worked: 22 }))).toBe('3311.00')
    expect(recurringAmount('3000', 'fixed', { sgk: 0, worked: 0 }).isZero()).toBe(true)
  })

  it('kalemin süresi uçları dahil sayılır, yıl sınırı geçilir', () => {
    expect(['2026-11', '2026-12', '2027-02', '2027-03'].map((m) => runsIn({ from_month: '2026-12', to_month: '2027-02' }, m))).toEqual([false, true, true, false])
    expect([nextMonth('2026-12'), previousMonth('2027-01')]).toEqual(['2027-01', '2026-12'])
  })

  it('zam yukarı yuvarlanır, asgari ücretin altında kalan asgariye çıkar', () => {
    expect(text(raisedWage(tl('40000'), { method: 'percent', value: '25.5', roundTo: 0 }, undefined))).toBe('50200.00')
    expect(text(raisedWage(tl('40001'), { method: 'percent', value: '10', roundTo: 100 }, undefined))).toBe('44100.00')
    expect(text(raisedWage(tl('30000'), { method: 'amount', value: '1000', roundTo: 0 }, tl('42966')))).toBe('42966.00')
    expect(text(raisedWage(tl('30000'), { method: 'amount', value: '1000', roundTo: 500 }, tl('42966')))).toBe('43000.00')
  })

  const slip = (over: Partial<ReviewSlip> & { wage?: string } = {}): ReviewSlip => ({
    payable: tl('40000'), days: 30, startedOn: null, endedOn: null, taxBase: tl('42500'), tax: tl('6375'),
    lines: [{ kind: 'earning', code: 'UCRET', name: 'Ücret', amount: tl(over.wage ?? '50000') }], ...over,
  })
  it('fark nedenleri kalemlerden bulunur', () => {
    expect(changesBetween(slip(), slip())).toEqual([])
    expect(changesBetween(undefined, slip())).toEqual([{ kind: 'started' }])
    expect(changesBetween(slip({ endedOn: '2026-01-20' }), undefined)).toEqual([{ kind: 'ended' }])
    expect(changesBetween(slip(), undefined)).toEqual([{ kind: 'absent' }])
    expect(changesBetween(slip(), slip({ wage: '55000' }))).toEqual([{ kind: 'wage' }])
    // Eksik gün ücret değişikliği sayılmaz
    expect(changesBetween(slip(), slip({ days: 25, wage: '41666.67' }))).toEqual([{ kind: 'days', from: 30, to: 25 }])
    expect(changesBetween(slip(), slip({ tax: tl('8500') }))).toEqual([{ kind: 'tax-up' }])
    const bonus = { kind: 'earning' as const, code: 'PRIM', name: 'Prim', amount: tl('5000') }
    expect(changesBetween(slip(), slip({ lines: [...slip().lines, bonus, bonus] }))).toEqual([{ kind: 'line', name: 'Prim', deduction: false, from: ZERO, to: tl('10000') }])
    expect([isNotable(tl('40000'), tl('43999')), isNotable(tl('40000'), tl('44001')), isNotable(tl('40000'), ZERO)]).toEqual([false, true, true])
  })

  it('tutar ve tarih Türkçe ve İngilizce biçimde okunur', () => {
    expect(['1.234,56', '1,234.56', '1.234', '1234,5', '12.500 TL', '0', '1.234.567,8'].map(readAmount)).toEqual(['1234.56', '1234.56', '1234.00', '1234.50', '12500.00', '0.00', '1234567.80'])
    expect(['-5', 'on', '1,2,3', '1.234,567', ''].map(readAmount)).toEqual(Array(5).fill(undefined))
    expect(['1.2.2027', '01/02/2027', '2027-02-01', '2027-02', '31.02.2027'].map(readDate)).toEqual(['2027-02-01', '2027-02-01', '2027-02-01', '2027-02-01', undefined])
  })

  it('tablo sütunları şapkasız tanınır; personel numarayla, yoksa tek adla bulunur', () => {
    const t = readTable('PERSONEL NO\tAdı Soyadı\tRenk\n1\tAyşe Işık\tmavi\n\tAYŞE IŞIK\t\n\tAli Can\t\n2\tAyşe Işık\t\n\n', personColumn)
    expect(t.ignored).toEqual(['Renk'])
    expect(t.rows.map((r) => r.line)).toEqual([2, 3, 4, 5])
    const find = personFinder([{ number: '1', name: 'Ayşe Işık' }, { number: '2', name: 'Ali Can' }, { number: '3', name: 'Ali Can' }])
    expect(t.rows.map((r) => find(r).problem)).toEqual(['', 'listede iki kez geçiyor', 'bu adda birden çok personel var; personel no sütunu ekleyin', '2 numaralı personelin adı Ali Can'])
  })
})
