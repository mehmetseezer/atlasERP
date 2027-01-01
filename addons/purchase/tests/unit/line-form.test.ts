import { describe, expect, it } from 'vitest'
import type { PurchaseOrderLineDto } from '../../contracts/index.ts'
import { editedLines, inputNumber, newLine } from '../../presentation/http/line-form.ts'

const line = (over: Partial<PurchaseOrderLineDto> = {}) =>
  ({ id: 'L1', description: 'Rulman', variantId: 'V', uomCode: 'C62', qtyOrdered: '2', unitPrice: '1250.5000', priceSource: 'supplier_price', discount: '10', requisitionLineId: 'R1', ...over }) as PurchaseOrderLineDto
const edit = (body: Record<string, string>, over: Partial<PurchaseOrderLineDto> = {}) => editedLines([line(over)], body)

describe('sipariş satırlarının tabloda düzenlenmesi', () => {
  it('ekrandaki değer aynen gelirse satır değişmemiştir', () => {
    expect(edit({ qty_L1: '2', price_L1: inputNumber('1250.5000', 2), discount_L1: '10' }).changed).toBe(false)
    expect(edit({}).changed).toBe(false)
  })
  it('miktar değişince bulunan fiyat yeniden aranır, elle yazılan fiyat ve talep bağı korunur', () => {
    const found = edit({ qty_L1: '5', price_L1: '1250,50' }).lines[0]!
    expect(found).toMatchObject({ qty: '5', discount: '10', requisitionLineId: 'R1' })
    expect(found).not.toHaveProperty('unitPrice')
    expect(edit({ qty_L1: '5' }, { priceSource: 'manual' }).lines[0]).toMatchObject({ unitPrice: '1250.5000' })
  })
  it('binlik ayırıcı okunur; silinen iskonto sıfırdır, silinen fiyat yeniden aranır', () => {
    expect(edit({ price_L1: '1.300,75' }).lines[0]).toMatchObject({ unitPrice: '1300,75' })
    expect(edit({ discount_L1: '' }).lines[0]).toMatchObject({ discount: '0' })
    expect(edit({ price_L1: '' }, { priceSource: 'manual' })).toMatchObject({ changed: true })
    expect(edit({ discount_L1: '' }, { discount: '0' }).changed).toBe(false)
  })
  it('siparişin teslim günü yeni satır sayılmaz; satırın günü ayrı adla gelir', () => {
    expect(newLine({ supplierId: 'S', expectedDate: '2026-06-10', variantId: '', qty: '' })).toBeNull()
    expect(newLine({ variantId: 'V', qty: '3', lineExpectedDate: '2026-06-12' })?.input).toEqual({ variantId: 'V', qty: '3', expectedDate: '2026-06-12' })
  })
})
