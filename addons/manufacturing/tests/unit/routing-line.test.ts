/** Rotalar: satır doğrulaması, tutar ve toplamlar (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readRoutingLines } from '../../application/routing-line.ts'
import { routingProblems } from '../../domain/routing.ts'

const LINE = { name: 'Örnek operasyon', workcenterId: 'kayit-1', setupMinutes: '2', runMinutes: '2', qualityCheck: true, serviceVariantId: 'kayit-1' } as const

const read = (lines: unknown) => {
  const r = new InputReader({})
  const value = readRoutingLines({ lines }, r)
  return { value, paths: r.issues.map((i) => i.path) }
}

describe('manufacturing · Rota satırları', () => {
  it('geçerli satırı kabul eder, liste olmayanı reddeder', () => {
    expect(read([LINE])).toMatchObject({ value: [{}], paths: [] })
    expect(read(undefined).paths).toEqual(['lines'])
  })

  it('eksik alanın hatası satır sırasını taşır', () => {
    expect(read([LINE, {}]).paths).toEqual(expect.arrayContaining(['lines.1.name', 'lines.1.workcenterId', 'lines.1.setupMinutes', 'lines.1.runMinutes']))
  })

  it('satırsız belge tam değildir', () => {
    expect(routingProblems([])).toHaveLength(1)
    expect(routingProblems([LINE])).toEqual([])
  })
})
