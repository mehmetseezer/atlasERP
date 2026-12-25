import { describe, expect, it } from 'vitest'
import { maturityBucket } from '../../application/instruments.ts'
import {
  INSTRUMENT_STATES,
  SLIP_TYPES,
  duplicateKey,
  isEntrySlip,
  nextSlips,
  normalizeSerial,
  partnerEffects,
  slipRule,
} from '../../domain/instrument.ts'

describe('çek/senet durum makinesi', () => {
  it('portföydeki evrak yalnızca izinli işlemlere girer; ödenen ve iade edilen evrak kapanmıştır', () => {
    expect(nextSlips('received', 'portfolio')).toEqual(['endorse', 'to_collection', 'to_guarantee', 'collected', 'bounced', 'return'])
    expect(nextSlips('received', 'endorsed')).toEqual(['bounced', 'to_portfolio'])
    expect(nextSlips('received', 'bounced')).toEqual(['return', 'to_portfolio'])
    expect(nextSlips('issued', 'issued')).toEqual(['collected', 'bounced', 'return'])
    for (const direction of ['received', 'issued'] as const)
      for (const state of ['paid', 'returned', 'cancelled', 'draft'] as const)
        expect(nextSlips(direction, state)).toEqual([])
  })

  it('giriş ve veriş dışındaki bordro taslak evrakı taşımaz', () => {
    for (const direction of ['received', 'issued'] as const)
      for (const type of SLIP_TYPES) {
        const rule = slipRule(direction, type)
        if (rule) expect(rule.from.includes('draft')).toBe(isEntrySlip(type))
      }
    expect(slipRule('issued', 'endorse')).toBeUndefined()
    expect(slipRule('received', 'issue')).toBeUndefined()
  })

  it('ciro edilmiş çek karşılıksızsa hem müşteri hem ciro edilen cari düzeltilir', () => {
    expect(partnerEffects('received', 'endorsed', 'bounced')).toEqual([
      { who: 'owner', side: 'debit', settles: false },
      { who: 'endorsee', side: 'credit', settles: false },
    ])
    expect(partnerEffects('received', 'draft', 'portfolio')).toEqual([{ who: 'owner', side: 'credit', settles: true }])
    expect(partnerEffects('issued', 'draft', 'issued')).toEqual([{ who: 'owner', side: 'debit', settles: true }])
    expect(partnerEffects('received', 'portfolio', 'bank_collection')).toEqual([])
    expect(partnerEffects('received', 'bounced', 'returned')).toEqual([])
  })

  it('aynı yoldan geri dönen evrakın cari etkisi sıfırlanır', () => {
    const sign = (direction: 'received' | 'issued', path: ReadonlyArray<(typeof INSTRUMENT_STATES)[number]>) => {
      const sum = { owner: 0, endorsee: 0 }
      for (const [i, to] of path.slice(1).entries())
        for (const e of partnerEffects(direction, path[i]!, to)) sum[e.who] += e.side === 'debit' ? 1 : -1
      return sum
    }
    expect(sign('received', ['draft', 'portfolio', 'endorsed', 'bounced', 'returned'])).toEqual({ owner: 0, endorsee: 0 })
    expect(sign('received', ['draft', 'portfolio', 'endorsed', 'portfolio', 'paid'])).toEqual({ owner: -1, endorsee: 0 })
    expect(sign('issued', ['draft', 'issued', 'bounced', 'returned'])).toEqual({ owner: 0, endorsee: 0 })
  })

  it('mükerrer anahtarı: çekte banka ya da hesap, senette cari; numaradaki boşluk ve harf boyu fark etmez', () => {
    const base = { direction: 'received', kind: 'cheque', serialNo: 'A1', bankId: 'b1', bankAccountId: null, partnerId: 'p1' } as const
    expect(duplicateKey(base)).toBe(duplicateKey({ ...base, partnerId: 'p2' }))
    expect(duplicateKey(base)).not.toBe(duplicateKey({ ...base, bankId: 'b2' }))
    expect(duplicateKey({ ...base, kind: 'note' })).not.toBe(duplicateKey({ ...base, kind: 'note', partnerId: 'p2' }))
    expect(normalizeSerial(' ab 12 34 ')).toBe('AB1234')
  })

  it('vade dilimi: bugün vadeli evrak gecikmiş sayılmaz', () => {
    const at = (due: string) => maturityBucket(due, '2026-06-10')
    expect([at('2026-06-09'), at('2026-06-10'), at('2026-06-17'), at('2026-06-18'), at('2026-07-10')]).toEqual([
      'overdue',
      'd7',
      'd7',
      'd30',
      'd30',
    ])
    expect([at('2026-08-09'), at('2026-09-08'), at('2026-09-09')]).toEqual(['d60', 'd90', 'later'])
  })
})
