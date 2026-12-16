import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { discoverModules, validateManifest } from '../src/index.ts'
import { manifestFor } from './fixtures.ts'

const dir = mkdtempSync(join(tmpdir(), 'atlas-manifest-'))
const moduleDir = join(dir, 'sales')
mkdirSync(moduleDir)
writeFileSync(join(moduleDir, 'index.mjs'), 'export default { register() {} }')
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const ctx = { folderName: 'sales', moduleDir, coreVersion: '1.0.0', sdkVersion: '1.0.0' }

describe('validateManifest', () => {
  it('PDF 5.1 örneğine uyan manifest’i kabul eder ve varsayılanları doldurur', () => {
    const result = validateManifest(
      manifestFor('sales', {
        dependencies: { required: { base: '^1.0.0' }, optional: { stock: '^1.0.0' } },
        capabilities: ['routes', 'migrations', 'events'],
        data: { tablePrefix: 'sales_', tables: [{ name: 'sales_orders', scope: 'company' }] },
        events: { publishes: [{ name: 'sales.order-confirmed.v1', realtime: true }], subscribes: ['product.price-changed.v1'] },
        permissions: ['sales.order.read', 'sales.order.confirm'],
      }),
      ctx
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.manifest.dependencies.optional).toEqual({ stock: '^1.0.0' })
      expect(Object.isFrozen(result.manifest.data.tables[0])).toBe(true)
    }
    const minimal = validateManifest(manifestFor('sales'), ctx)
    expect(minimal.ok && minimal.manifest.data.tablePrefix).toBe('sales_')
  })

  it('tüm ihlalleri birlikte raporlar (geçersiz manifest, uyumsuz sürüm, eksik entry)', () => {
    const result = validateManifest(
      {
        id: 'Satis',
        version: 'bir',
        entry: './yok.ts',
        trust: 'external',
        platform: { core: '^2.0.0', sdk: '^1.0.0' },
        dependencies: { required: { base: 'bilmem' } },
        capabilities: ['teleport'],
        data: { tablePrefix: 'orders_', tables: [{ name: 'stock_moves', scope: 'company' }] },
        events: { publishes: ['stock.moved.v1'] },
        permissions: ['stock.move.create', 'sales.read'],
      },
      ctx
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      const paths = result.issues.map((i) => i.path)
      for (const expected of [
        'id',
        'name',
        'version',
        'entry',
        'trust',
        'platform.core',
        'dependencies.required.base',
        'capabilities[0]',
        'data.tablePrefix',
        'data.tables[0].name',
        'events.publishes[0]',
        'permissions[0]',
        'permissions[1]',
        'capabilities',
      ]) {
        expect(paths, expected).toContain(expected)
      }
    }
  })

  it('entry modül klasörünün dışına çıkamaz', () => {
    const result = validateManifest(manifestFor('sales', { entry: '../../etc/passwd' }), ctx)
    expect(result.ok).toBe(false)
  })
})

describe('discoverModules', () => {
  it('module.json içeren klasörleri sıralı bulur; okunamayan manifest’i hata olarak işaretler', () => {
    const root = join(dir, 'roots')
    for (const [name, content] of [
      ['zeta', '{}'],
      ['alpha', '{}'],
      ['broken', '{ bozuk'],
    ] as const) {
      mkdirSync(join(root, name), { recursive: true })
      writeFileSync(join(root, name, 'module.json'), content)
    }
    mkdirSync(join(root, 'no-manifest'))
    const found = discoverModules([root])
    expect(found.map((m) => m.folderName)).toEqual(['alpha', 'broken', 'zeta'])
    expect(found[1]!.error).toMatch(/okunamadı/)
  })
})
