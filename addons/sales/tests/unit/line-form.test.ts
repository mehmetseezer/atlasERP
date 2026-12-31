import { describe, expect, it } from 'vitest'
import type { SalesLineDto, SalesLineInput } from '../../contracts/index.ts'
import { chainOf, editedLines, inputNumber, newLine } from '../../presentation/http/line-form.ts'

const line = (over: Partial<SalesLineDto> = {}) =>
  ({ id: 'L1', type: 'product', description: 'Su', variantId: 'V', qty: '2', unitPrice: '1250.5000', listPrice: '1250.5000', discounts: ['10', '0', '0'], ...over }) as SalesLineDto
const asInput = (l: SalesLineDto) => ({ type: l.type, variantId: l.variantId, qty: l.qty, unitPrice: l.unitPrice, discount1: '10', discount2: '0', discount3: '0' }) as SalesLineInput
const edit = (body: Record<string, string>, over: Partial<SalesLineDto> = {}) => editedLines([line(over)], body, asInput)

describe('satırların tabloda düzenlenmesi', () => {
  it('ekrandaki değer aynen gelirse satır değişmemiştir', () => {
    const shown = { qty_L1: inputNumber('2'), price_L1: inputNumber('1250.5000', 2), discount_L1: '10' }
    expect(shown.price_L1).toBe('1250,50')
    expect(edit(shown)).toMatchObject({ changed: false, lines: [{ qty: '2', unitPrice: '1250.5000' }] })
    expect(edit({})).toMatchObject({ changed: false })
  })
  it('miktar değişince liste fiyatı yeniden aranır, elle verilen fiyat korunur', () => {
    const listed = edit({ qty_L1: '5', price_L1: '1250,50' }).lines[0]!
    expect(listed).toMatchObject({ qty: '5', discount1: '10' })
    expect(listed).not.toHaveProperty('unitPrice')
    expect(edit({ qty_L1: '5' }, { listPrice: '1400' }).lines[0]).toMatchObject({ qty: '5', unitPrice: '1250.5000' })
  })
  it('binlik ayırıcılı fiyat ve iskonto zinciri okunur', () => {
    expect(edit({ price_L1: '1.300,75', discount_L1: '10 + 5' })).toMatchObject({ changed: true, lines: [{ unitPrice: '1300,75', discount1: '10', discount2: '5' }] })
    expect(edit({ discount_L1: '' }).lines[0]).not.toHaveProperty('discount1')
    expect(chainOf('%10+5')).toEqual({ discount1: '10', discount2: '5' })
    expect(chainOf('1+2+3+4').discount3).toBe('3+4')
  })
  it('boş bırakılan yeni satır alanları satır açmaz', () => {
    expect(newLine({ customerId: 'C', type: 'product', variantId: '', qty: '', discount: '' })).toBeNull()
    expect(newLine({ customerId: 'C', type: 'product', variantId: 'V', qty: '3', discount: '5' })?.input).toEqual({ type: 'product', variantId: 'V', qty: '3', discount1: '5' })
  })
})
