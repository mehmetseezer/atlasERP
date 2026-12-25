import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { businessRoles } from '../../domain/role-templates.ts'

const root = new URL('../../../', import.meta.url)
const catalog = readdirSync(root)
  .filter((m) => m !== 'example' && !m.includes('.'))
  .flatMap((m) => (JSON.parse(readFileSync(new URL(`${m}/module.json`, root), 'utf8')) as { permissions: Array<string | { name: string }> }).permissions)
  .map((p) => (typeof p === 'string' ? p : p.name))
const role = (name: string) => businessRoles(catalog).find((r) => r.name === name)!.permissions

describe('hazır iş rolleri', () => {
  it('yalnızca kurulu modüllerin rolleri önerilir', () => {
    expect(businessRoles(['base.role.read', 'stock.move.read']).map((r) => r.name)).toEqual(['Depo sorumlusu', 'Denetçi (salt okuma)'])
  })
  it('hiçbir rol modül ayarını, sistem izinlerini ve rol yönetimini almaz', () => {
    for (const r of businessRoles(catalog)) {
      expect(r.permissions.length, r.name).toBeGreaterThan(5)
      expect(r.permissions.filter((p) => /settings\.manage$|\.record(-fulfilment)?$|provider\.manage$|^base\..*\.manage$/.test(p)), r.name).toEqual([])
    }
  })
  it('temsilci kendi kayıtlarıyla sınırlıdır, denetçi değişiklik yapamaz', () => {
    expect(role('Satış temsilcisi')).toEqual(expect.arrayContaining(['crm.lead.convert', 'sales.quotation.create']))
    expect(role('Satış temsilcisi').filter((p) => /read-all|delete|export|order\.(confirm|override-price)/.test(p))).toEqual([])
    expect(role('Denetçi (salt okuma)').filter((p) => !/\.(read|read-all|report)$/.test(p))).toEqual([])
  })
})
