import { describe, expect, it } from 'vitest'
import { HealthRegistry, Metrics } from '../src/index.ts'

describe('Metrics', () => {
  it('counter, gauge ve summary değerlerini etiketleriyle toplar ve Prometheus biçiminde verir', () => {
    const m = new Metrics()
    const c = m.counter('atlas_test_total', 'test sayacı')
    c.inc({ outcome: 'ok' })
    c.inc({ outcome: 'ok' }, 2)
    c.inc({ outcome: 'failed' })
    let depth = 3
    m.gauge('atlas_queue_depth', 'kuyruk', () => depth)
    const s = m.summary('atlas_duration_ms', 'süre')
    s.observe(5, { name: 'a' })
    s.observe(15, { name: 'a' })
    depth = 4
    expect(m.snapshot()).toEqual([
      { name: 'atlas_test_total', type: 'counter', help: 'test sayacı', labels: { outcome: 'ok' }, value: 3 },
      { name: 'atlas_test_total', type: 'counter', help: 'test sayacı', labels: { outcome: 'failed' }, value: 1 },
      { name: 'atlas_queue_depth', type: 'gauge', help: 'kuyruk', labels: {}, value: 4 },
      { name: 'atlas_duration_ms', type: 'summary', help: 'süre', labels: { name: 'a' }, value: 20, count: 2, max: 15 },
    ])
    expect(m.toPrometheus()).toContain('# TYPE atlas_test_total counter\natlas_test_total{outcome="ok"} 3\n')
    expect(m.toPrometheus()).toContain('atlas_duration_ms_count{name="a"} 2')
    expect(m.counter('atlas_test_total', 'x')).toBeDefined() // aynı tür yeniden alınabilir
    expect(() => m.gauge('atlas_test_total', 'x', () => 1)).toThrow(/farklı türle/)
    expect(() => m.counter('Geçersiz-Ad', 'x')).toThrow()
  })
})

describe('HealthRegistry', () => {
  it('kritik hata failed, kritik olmayan hata degraded; istisna failed sayılır', async () => {
    const h = new HealthRegistry()
    h.register({ name: 'db', critical: true, check: () => ({ status: 'ok' }) })
    h.register({ name: 'outbox', check: () => ({ status: 'degraded', details: { dead: 2 } }) })
    expect((await h.run()).status).toBe('degraded')
    h.register({ name: 'cache', check: () => ({ status: 'failed' }) })
    const report = await h.run()
    expect(report.status).toBe('degraded')
    expect(report.checks.find((c) => c.name === 'cache')!.status).toBe('degraded')
    h.register({
      name: 'modules',
      critical: true,
      check: () => {
        throw new Error('runtime yok')
      },
    })
    const failed = await h.run()
    expect(failed.status).toBe('failed')
    expect(failed.checks.find((c) => c.name === 'modules')).toMatchObject({ status: 'failed', details: { error: 'runtime yok' } })
    expect(() => h.register({ name: 'db', check: () => ({ status: 'ok' }) })).toThrow(/zaten/)
  })
})
