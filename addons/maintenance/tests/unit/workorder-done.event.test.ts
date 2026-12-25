/** maintenance.workorder-done.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseWorkorderDoneV1 } from '../../contracts/events/workorder-done.v1.ts'

describe('maintenance.workorder-done.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseWorkorderDoneV1({ workOrderId: 'Örnek Kayıt', number: 'Örnek İş emri no', equipmentId: 'kayit-1', type: 'preventive', downtimeMinutes: 3, laborCost: '12.5', partsCost: '12.5' })).toEqual({ workOrderId: 'Örnek Kayıt', number: 'Örnek İş emri no', equipmentId: 'kayit-1', type: 'preventive', downtimeMinutes: 3, laborCost: '12.5', partsCost: '12.5' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseWorkorderDoneV1({ ...{ workOrderId: 'Örnek Kayıt', number: 'Örnek İş emri no', equipmentId: 'kayit-1', type: 'preventive', downtimeMinutes: 3, laborCost: '12.5', partsCost: '12.5' }, workOrderId: undefined })).toThrow()
  })
})
