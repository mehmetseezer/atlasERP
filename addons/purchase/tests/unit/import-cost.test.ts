import { Money } from '@atlas/kernel'
import { describe, expect, it } from 'vitest'
import { basisProblem, freeStart, goodsValue, shareCosts, type CostTarget } from '../../domain/import-cost.ts'

const tl = (v: string) => Money.parse(v, 'TRY')
const targets: CostTarget[] = [
  { value: tl('3000'), qty: '10', weight: '50' },
  { value: tl('1000'), qty: '30', weight: '150' },
]
const share = (basis: 'value' | 'qty' | 'weight', amount: string) => shareCosts([{ basis, amount: tl(amount) }], targets, 'TRY').map((m) => m.toDecimalString())

describe('ithalat masrafının dağıtımı', () => {
  it('bedele, miktara ve ağırlığa göre böler; toplam korunur', () => {
    expect(share('value', '100')).toEqual(['75.00', '25.00'])
    expect(share('qty', '100')).toEqual(['25.00', '75.00'])
    expect(share('weight', '0.01')).toEqual(['0.00', '0.01'])
    expect(shareCosts([{ basis: 'value', amount: tl('100') }, { basis: 'qty', amount: tl('10') }], targets, 'TRY').map((m) => m.toDecimalString())).toEqual(['77.50', '32.50'])
  })
  it('dağıtımı olanaksız kılan eksikleri söyler', () => {
    expect(basisProblem('weight', [{ ...targets[0]!, weight: null }])).toMatch(/ağırlı/)
    expect(basisProblem('value', [{ ...targets[0]!, value: tl('0') }])).toMatch(/bedel/)
    expect(basisProblem('qty', targets)).toBeUndefined()
  })
  it('malın bedeli siparişin iskontolu tutarından ve kurundan bulunur', () => {
    expect(goodsValue({ subtotal: '1000.00', ordered: '40' }, '10', 'USD', '42.5', 'TRY').toDecimalString()).toBe('10625.00')
    expect(goodsValue({ subtotal: '100.00', ordered: '3' }, '1', 'TRY', '1', 'TRY').toDecimalString()).toBe('33.33')
  })
  it('kabulün başka dosyaya verilmemiş ilk yeterli aralığını bulur', () => {
    const taken = [{ start: '10', size: '20' }, { start: '40', size: '10' }]
    expect(freeStart('100', '10', taken)).toBe('0')
    expect(freeStart('100', '11', taken)).toBe('50')
    expect(freeStart('55', '11', taken)).toBeUndefined()
  })
})
