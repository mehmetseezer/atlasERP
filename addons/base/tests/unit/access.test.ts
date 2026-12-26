import { describe, expect, it } from 'vitest'
import { effectivePermissions, isViewing, levelOf, overrideFor } from '../../domain/access.ts'

describe('kullanıcı bazlı yetki', () => {
  it('kişiye verilen izin eklenir, kişiden alınan rolden gelse de düşer', () => {
    const result = effectivePermissions(['sales.order.read', 'sales.order.delete'], new Map([['sales.order.delete', 'deny'], ['crm.lead.read', 'allow']]))
    expect([...result].sort()).toEqual(['crm.lead.read', 'sales.order.read'])
  })

  it('rolle aynı olan seçim kişiye özel kayıt bırakmaz', () => {
    expect(overrideFor(true, true)).toBeUndefined()
    expect(overrideFor(false, false)).toBeUndefined()
    expect(overrideFor(true, false)).toBe('allow')
    expect(overrideFor(false, true)).toBe('deny')
  })

  it('modül düzeyi verilen izinlerden bulunur', () => {
    const all = ['sales.order.read', 'sales.order.read-all', 'sales.order.update']
    expect(levelOf(all, new Set())).toBe('none')
    expect(levelOf(all, new Set(['sales.order.read', 'sales.order.read-all']))).toBe('read')
    expect(levelOf(all, new Set(['sales.order.update']))).toBe('partial')
    expect(levelOf(all, new Set(all))).toBe('full')
  })

  it('yalnız görüntüleme başkasının kayıtlarını açmaz', () => {
    expect(isViewing('sales.order.read')).toBe(true)
    expect(isViewing('sales.order.read-all')).toBe(false)
  })
})
