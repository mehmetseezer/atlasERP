import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { ModuleManifest } from '@atlas/sdk'
import { resolveModules } from '../src/index.ts'

function m(id: string, required: Record<string, string> = {}, optional: Record<string, string> = {}, version = '1.0.0'): ModuleManifest {
  return {
    id,
    name: id,
    version,
    entry: './index.ts',
    trust: 'internal',
    platform: { core: '^1.0.0', sdk: '^1.0.0' },
    dependencies: { required, optional },
    capabilities: [],
    data: { tablePrefix: `${id}_`, tables: [] },
    events: { publishes: [], subscribes: [] },
    permissions: [],
  }
}
const graph = (...list: ModuleManifest[]) => new Map(list.map((x) => [x.id, x]))
const v = '^1.0.0'

describe('resolveModules', () => {
  it('PDF Şekil 9 benzeri grafı deterministik topolojik sıraya koyar (eşit seviyede alfabetik)', () => {
    const result = resolveModules(
      graph(
        m('sales', { base: v, contacts: v, product: v }, { stock: v }),
        m('accounting', { sales: v }),
        m('stock', { base: v, product: v }),
        m('product', { base: v }),
        m('contacts', { base: v }),
        m('base')
      )
    )
    expect(result.order).toEqual(['base', 'contacts', 'product', 'stock', 'sales', 'accounting'])
    expect(result.failed.size).toBe(0)
    expect(result.optionalEdges.get('sales')).toEqual(['stock'])
  })

  it('optional bağımlılık yoksa modül onsuz çözülür', () => {
    const result = resolveModules(graph(m('base'), m('sales', { base: v }, { stock: v })))
    expect(result.order).toEqual(['base', 'sales'])
    expect(result.optionalEdges.get('sales')).toEqual([])
  })

  it('eksik required bağımlılık modülü ve ona bağlıları reddeder', () => {
    const result = resolveModules(graph(m('base'), m('sales', { product: v }), m('accounting', { sales: v })))
    expect(result.order).toEqual(['base'])
    expect(result.failed.get('sales')).toMatch(/eksik required bağımlılık: product/)
    expect(result.failed.get('accounting')).toMatch(/required bağımlılık başarısız: sales/)
  })

  it('uyumsuz sürümü reddeder; uyumsuz optional’ı uyarıyla yok sayar', () => {
    const result = resolveModules(
      graph(m('base', {}, {}, '2.1.0'), m('sales', { base: v }), m('crm', {}, { base: v }))
    )
    expect(result.failed.get('sales')).toMatch(/sürüm uyumsuz: base@2.1.0/)
    expect(result.order).toEqual(['base', 'crm'])
    expect(result.warnings[0]).toMatch(/crm: optional bağımlılık base@2.1.0/)
  })

  it('döngüsel bağımlılığı yolu ile birlikte açık hata olarak raporlar', () => {
    const result = resolveModules(
      graph(m('base'), m('a', { b: v }), m('b', { c: v }), m('c', { a: v }), m('d', { a: v }))
    )
    expect(result.order).toEqual(['base'])
    expect(result.failed.get('a')).toBe('döngüsel bağımlılık: a → b → c → a')
    expect(result.failed.get('c')).toMatch(/döngüsel bağımlılık/)
    expect(result.failed.get('d')).toMatch(/başarısız: a|döngüsel/)
  })

  it('depodaki modüllerin sürüm aralıkları birbirini karşılar; uyarı ve hata çıkmaz', () => {
    const addons = new URL('../../../addons/', import.meta.url)
    const manifests = readdirSync(addons)
      .map((id) => new URL(`${id}/module.json`, addons))
      .filter((file) => existsSync(file))
      .map((file) => JSON.parse(readFileSync(file, 'utf8')) as ModuleManifest)
      // Ham manifestte isteğe bağlı alanlar eksik olabilir; ayrıştırıcının varsayılanlarıyla aynı
      .map((x) => ({ ...x, dependencies: { required: x.dependencies?.required ?? {}, optional: x.dependencies?.optional ?? {} } }))
    const result = resolveModules(graph(...manifests))
    expect(result.warnings).toEqual([])
    expect([...result.failed]).toEqual([])
    expect(result.optionalEdges.get('pos')).toContain('edocument')
  })
})
