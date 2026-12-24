import { describe, expect, it } from 'vitest'
import { compareEntries, isUnder, local, sides, summarize, type Sortable } from '../../domain/ledger.ts'
import { vatOffsetLines } from '../../domain/vat-offset.ts'

const vat = (accountId: string, balance: string) => ({ accountId, balance: local(balance) })
const flat = (lines: ReturnType<typeof vatOffsetLines>) =>
  lines.map((l) => [l.accountId, l.debit.toDecimalString(), l.credit.toDecimalString()])

describe('defter hesapları', () => {
  it('alt hesap kapsamı: sınıf ve grup rakamla, ana hesap noktayla genişler', () => {
    expect(isUnder('120.01', '12')).toBe(true)
    expect(isUnder('120.01', '120')).toBe(true)
    expect(isUnder('120.010', '120.01')).toBe(false)
    expect(isUnder('121', '120')).toBe(false)
  })
  it('madde sırası: tarih, aynı günde açılış önce, sonra fiş numarası', () => {
    const e = (date: string, number: string, type: Sortable['type'] = 'general') => ({ date, number, type })
    const sorted = [
      e('2026-01-02', 'YF-1'),
      e('2026-01-01', 'YF-1000000'),
      e('2026-01-01', 'YF-999999'),
      e('2026-01-01', 'YF-1000001', 'opening'),
    ].sort(compareEntries)
    expect(sorted.map((x) => x.number)).toEqual(['YF-1000001', 'YF-999999', 'YF-1000000', 'YF-1'])
  })
  it('devir, dönem ve kümülatif toplam; alacak bakiyesi alacak sütununda', () => {
    const line = (before: boolean, debit: string, credit: string) => ({ before, debit: local(debit), credit: local(credit) })
    const s = summarize([line(true, '100', '0'), line(false, '20', '0'), line(false, '0', '150.50')])
    expect([s.opening, s.debit, s.credit, s.totalDebit, s.balance].map((m) => m.toDecimalString())).toEqual([
      '100.00',
      '20.00',
      '150.50',
      '120.00',
      '-30.50',
    ])
    expect(sides(s.balance).credit.toDecimalString()).toBe('30.50')
  })
})

describe('KDV mahsubu (kabul 6)', () => {
  it('hesaplanan fazlaysa fark ödenecek vergiye yazılır', () => {
    expect(flat(vatOffsetLines([vat('191', '100'), vat('391', '-250')], vat('190', '0'), '360'))).toEqual([
      ['391', '250.00', '0.00'],
      ['191', '0.00', '100.00'],
      ['360', '0.00', '150.00'],
    ])
  })
  it('önceki dönemden devreden KDV ödenecekten düşülür', () => {
    expect(flat(vatOffsetLines([vat('391', '-250')], vat('190', '80'), '360'))).toEqual([
      ['391', '250.00', '0.00'],
      ['190', '0.00', '80.00'],
      ['360', '0.00', '170.00'],
    ])
    expect(flat(vatOffsetLines([vat('391', '-50')], vat('190', '80'), '360')).at(-1)).toEqual(['190', '0.00', '50.00'])
  })
  it('indirilecek fazlaysa fark devredene eklenir; bakiye yoksa satır oluşmaz', () => {
    expect(flat(vatOffsetLines([vat('191', '300'), vat('391', '-250')], vat('190', '80'), '360'))).toEqual([
      ['391', '250.00', '0.00'],
      ['190', '50.00', '0.00'],
      ['191', '0.00', '300.00'],
    ])
    expect(vatOffsetLines([vat('191', '0')], vat('190', '80'), '360')).toEqual([])
  })
  it('iadeyle ters dönen bakiye karşı tarafta kapanır', () => {
    expect(flat(vatOffsetLines([vat('191', '-10'), vat('391', '-5')], vat('190', '0'), '360'))).toEqual([
      ['191', '10.00', '0.00'],
      ['391', '5.00', '0.00'],
      ['360', '0.00', '15.00'],
    ])
  })
})
