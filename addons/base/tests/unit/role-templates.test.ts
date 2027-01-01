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
  it('belgenin başka modülde doğurduğu işin izni de roldedir', () => {
    const needs: Record<string, string[]> = {
      // Satışçı stoğu, müşterinin borcunu ve sevkini görmeden söz veremez (ADR-0070).
      'Satış temsilcisi': ['stock.transfer.read', 'finance.balance.read'],
      'Satış yöneticisi': ['stock.transfer.read', 'stock.order.request', 'finance.ledger.read', 'finance.invoice.create', 'base.approval.read', 'base.user.read'],
      'Filo sorumlusu': ['finance.vendor-bill.create', 'product.product.read'],
      'Nakliye sorumlusu': ['finance.invoice.create', 'finance.vendor-bill.create', 'finance.payment-request.create', 'fleet.vehicle.read', 'contacts.partner.read-all'],
      'Satın alma uzmanı': ['base.company.read', 'stock.order.request', 'stock.transfer.read', 'finance.balance.read', 'purchase.order.write-message', 'finance.vendor-bill.create', 'base.approval.read', 'contacts.partner.read-all', 'logistics.trip.read'],
      'Depo sorumlusu': ['stock.order.request', 'maintenance.request.create'],
      'Üretim planlamacı': ['purchase.requisition.submit', 'base.approval.read'],
      'Üretim operatörü': ['maintenance.request.create'],
      'Finans uzmanı': ['base.approval.read', 'logistics.trip.advance', 'finance.payment.create', 'logistics.trip.read', 'logistics.order.read'],
      'Muhasebeci': ['logistics.trip.read', 'logistics.order.read', 'base.approval.read', 'finance.invoice.create'],
      'Proje yöneticisi': ['finance.invoice.create', 'product.product.read', 'contacts.partner.read-all'],
      'Destek temsilcisi': ['project.timesheet.create', 'contacts.partner.read-all'],
      'Çalışan (self servis)': ['base.approval.read'],
    }
    for (const [name, permissions] of Object.entries(needs)) expect(role(name), name).toEqual(expect.arrayContaining(permissions))
    // Görev ayrılığı: tedarikçi anlaşması ve talep onayı satın alma uzmanında değildir
    expect(role('Satın alma uzmanı').filter((p) => /agreement\.manage|requisition\.approve/.test(p))).toEqual([])
  })
  it('temsilci kendi kayıtlarıyla sınırlıdır, denetçi değişiklik yapamaz', () => {
    expect(role('Satış temsilcisi')).toEqual(expect.arrayContaining(['crm.lead.convert', 'sales.quotation.create']))
    expect(role('Satış temsilcisi').filter((p) => /read-all|delete|export|order\.(confirm|override-price)/.test(p))).toEqual([])
    expect(role('Denetçi (salt okuma)').filter((p) => !/\.(read|read-all|report)$/.test(p))).toEqual([])
  })
})
