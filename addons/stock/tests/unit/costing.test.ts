/** Maliyetlendirme (iş kuralları 3 ve 7; kabul 1). */
import { describe, expect, it } from 'vitest'
import { issue, receive } from '../../domain/costing.ts'
import { COST, QTY, format, parse } from '../../domain/decimal.ts'

const q = (t: string) => parse(t, QTY)
const c = (t: string) => parse(t, COST)

describe('stock · maliyet', () => {
  it('ondalıklar half-up yuvarlanır', () => {
    expect(format(parse('1.23456', 4), 4)).toBe('1.2346')
    expect(format(parse('-0.5', 0), 0)).toBe('-1')
    expect(format(12500n, 3)).toBe('12.500')
  })

  it('ortalama: 100 × 10 + 100 × 12 → 11,00; 50 çıkış 550,00 (kabul 1)', () => {
    const a = receive('average', { qty: 0n, unitCost: 0n }, q('100'), c('10'))
    const b = receive('average', a.state, q('100'), c('12'))
    expect(format(b.state.unitCost, COST)).toBe('11.0000')
    const out = issue('average', b.state, q('50'))
    expect(format(out.value, 2)).toBe('550.00')
  })

  it('FIFO: aynı çıkış en eski katmandan 500,00 (kabul 1)', () => {
    const layers = [
      { id: 'a', qtyRemaining: q('100'), unitCost: c('10') },
      { id: 'b', qtyRemaining: q('100'), unitCost: c('12') },
    ]
    const out = issue('fifo', { qty: q('200'), unitCost: c('12') }, q('50'), layers)
    expect(format(out.value, 2)).toBe('500.00')
    expect(out.consumed).toEqual([{ id: 'a', qty: q('50') }])
    const cross = issue('fifo', { qty: q('200'), unitCost: c('12') }, q('150'), layers)
    expect(format(cross.value, 2)).toBe('1600.00')
  })

  it('negatif stok: son bilinen maliyetle çıkar, giriş farkı düzeltme olarak döner (kabul 2)', () => {
    const s0 = receive('average', { qty: 0n, unitCost: 0n }, q('10'), c('10')).state
    const out = issue('average', s0, q('15'))
    expect(format(out.value, 2)).toBe('150.00')
    expect(out.state.qty).toBe(q('-5'))
    const back = receive('average', out.state, q('10'), c('12'))
    expect(format(back.correction, 2)).toBe('10.00') // 5 × (12 − 10)
    expect(back.state.qty).toBe(q('5'))
    expect(format(back.state.unitCost, COST)).toBe('12.0000')
  })
})
