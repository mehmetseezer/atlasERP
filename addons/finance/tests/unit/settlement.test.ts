/** finance kapatma, kasa ve yöntem kuralları (Modül Kitapçığı finance, iş kuralları 8, 13; kabul 4, 5). */
import { Money } from '@atlas/kernel'
import { describe, expect, it } from 'vitest'
import {
  fxDifference,
  lowestClosing,
  matchSlices,
  methodOf,
  oldestFirst,
  paymentLedger,
  type OpenSlice,
} from '../../domain/settlement.ts'

const tl = (text: string) => Money.parse(text, 'TRY')
const slice = (entryId: string, dueDate: string, amount: string): OpenSlice => ({
  entryId,
  installmentId: null,
  date: dueDate,
  dueDate,
  docNo: entryId,
  residual: tl(amount),
})
const text = (matches: ReturnType<typeof matchSlices>) =>
  matches.map((m) => `${m.debit.entryId}/${m.credit.entryId}:${m.amount.toDecimalString()}`)

describe('FIFO kapatma (iş kuralı 8)', () => {
  it('vadesi en eski faturadan başlar; artan tutar avans kalır', () => {
    const invoices = [slice('C', '2026-03-01', '300'), slice('A', '2026-01-01', '100'), slice('B', '2026-02-01', '200')]
    const ordered = [...invoices].sort(oldestFirst)
    expect(text(matchSlices(ordered, [slice('T', '2026-04-01', '250')]))).toEqual(['A/T:100.00', 'B/T:150.00'])
    const all = matchSlices(ordered, [slice('T', '2026-04-01', '1000')])
    expect(all.reduce((s, m) => s.add(m.amount), tl('0')).toDecimalString()).toBe('600.00')
  })

  it('sınır verilince yalnızca o kadar kapatır; boş tarafta eşleşme yoktur', () => {
    const debit = [slice('A', '2026-01-01', '100')]
    expect(text(matchSlices(debit, [slice('T', '2026-01-01', '80')], tl('30')))).toEqual(['A/T:30.00'])
    expect(matchSlices(debit, [])).toEqual([])
  })

  it('1.000 EUR, fatura kuru 35, tahsilat kuru 36: 1.000 TL kur farkı', () => {
    expect(fxDifference(Money.parse('1000', 'EUR'), '35', '36', 'TRY').toDecimalString()).toBe('1000.00')
  })
})

describe('kasa ve yöntem', () => {
  it('geçmiş tarihli çıkış ara günü eksiye düşürüyorsa yakalanır (iş kuralı 13)', () => {
    const moves = [
      { date: '2026-01-01', amount: tl('100') },
      { date: '2026-01-05', amount: tl('-90') },
      { date: '2026-01-10', amount: tl('500') },
      { date: '2026-01-03', amount: tl('-50') },
    ]
    expect(lowestClosing(moves, '2026-01-03', 'TRY').toDecimalString()).toBe('-40.00')
    expect(lowestClosing(moves, '2026-01-10', 'TRY').toDecimalString()).toBe('460.00')
  })

  it('POS yalnızca tahsilat, kredi kartı yalnızca ödeme alır', () => {
    expect(methodOf({ kind: 'cashbox' }, 'in')).toBe('cash')
    expect(methodOf({ kind: 'bank', type: 'pos' }, 'in')).toBe('credit_card')
    // Karta iade: banka POS alacağından düşer.
    expect(methodOf({ kind: 'bank', type: 'pos' }, 'out')).toBe('credit_card')
    expect(methodOf({ kind: 'bank', type: 'credit_card' }, 'in')).toBeUndefined()
  })

  it('tahsilat alacak, ödeme borç yazar; iptal ters taraftır', () => {
    expect(paymentLedger('in', '10.00')).toEqual({ debit: '0.00', credit: '10.00' })
    expect(paymentLedger('in', '10.00', true)).toEqual({ debit: '10.00', credit: '0.00' })
    expect(paymentLedger('out', '10.00')).toEqual({ debit: '10.00', credit: '0.00' })
  })
})
