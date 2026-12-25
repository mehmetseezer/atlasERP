/** AQL tabloları: satır doğrulaması, tutar ve toplamlar (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readAqlTableLines } from '../../application/aql-table-line.ts'
import { aqlTableProblems } from '../../domain/aql-table.ts'

const LINE = { lotFrom: 2, lotTo: 2, sampleSize: 2, acceptNumber: 2 } as const

const read = (lines: unknown) => {
  const r = new InputReader({})
  const value = readAqlTableLines({ lines }, r)
  return { value, paths: r.issues.map((i) => i.path) }
}

describe('quality · AQL tablosu satırları', () => {
  it('geçerli satırı kabul eder, liste olmayanı reddeder', () => {
    expect(read([LINE])).toMatchObject({ value: [{}], paths: [] })
    expect(read(undefined).paths).toEqual(['lines'])
  })

  it('eksik alanın hatası satır sırasını taşır', () => {
    expect(read([LINE, {}]).paths).toEqual(expect.arrayContaining(['lines.1.lotFrom', 'lines.1.sampleSize', 'lines.1.acceptNumber']))
  })

  it('satırsız belge tam değildir', () => {
    expect(aqlTableProblems([])).toHaveLength(1)
    expect(aqlTableProblems([LINE])).toEqual([])
  })
})
