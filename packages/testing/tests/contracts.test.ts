import { describe, expect, it } from 'vitest'
import type { ModuleManifest } from '@atlas/sdk'
import { assertModuleContracts, checkModuleContracts } from '../src/index.ts'

const manifest = {
  id: 'sales',
  permissions: ['sales.order.read', 'sales.order.write', 'sales.order.unused'],
  events: { publishes: [{ name: 'sales.order-confirmed.v1' }, { name: 'sales.order-cancelled.v1' }], subscribes: ['stock.delivery-done.v1'] },
} as unknown as ModuleManifest

describe('checkModuleContracts', () => {
  it('izin, yayımcı ve tüketici tutarsızlıklarını bulur', () => {
    const report = checkModuleContracts({
      manifest,
      handlers: [
        { name: 'sales.confirm.v1', owner: 'sales', kind: 'command', access: { permission: 'sales.order.write' } },
        { name: 'sales.secret.v1', owner: 'sales', kind: 'query', access: { permission: 'sales.order.admin' } },
        { name: 'sales.ping.v1', owner: 'sales', kind: 'query', access: { public: true } },
        { name: 'stock.x.v1', owner: 'stock', kind: 'command', access: { permission: 'stock.x' } },
      ],
      publishers: [
        { owner: 'sales', event: { name: 'sales.order-confirmed.v1' }, validate: () => ({}) },
        { owner: 'sales', event: { name: 'sales.order-cancelled.v1' } },
      ],
      subscribers: [],
      routes: [{ owner: 'sales', name: 'sales.orders.index', definition: { access: { permission: 'sales.order.read' } } }],
    })
    expect(report.errors).toEqual([
      'query sales.secret.v1: "sales.order.admin" izni manifestte bildirilmemiş.',
      'olay sales.order-cancelled.v1: yayımcı şema doğrulaması (validate) bildirmiyor.',
      'olay stock.delivery-done.v1: manifestte abone olunuyor ama tüketici kaydı yok.',
    ])
    expect(report.warnings).toEqual(['izin sales.order.unused: hiçbir command, query veya route kullanmıyor.'])
    expect(() => assertModuleContracts({ manifest, handlers: [], publishers: [], subscribers: [] })).toThrow(/sözleşme hataları/)
  })
})
