/** Ürün reçeteleri: satır doğrulaması, tutar ve toplamlar (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readBomLines } from '../../application/bom-line.ts'
import { bomProblems } from '../../domain/bom.ts'

const LINE = { variantId: 'kayit-1', qty: '2', uomCode: 'Örnek birim (boşsa stok birimi)', scrapPercent: '2', operationNo: 2 } as const

const read = (lines: unknown) => {
  const r = new InputReader({})
  const value = readBomLines({ lines }, r)
  return { value, paths: r.issues.map((i) => i.path) }
}

describe('manufacturing · Ürün reçetesi satırları', () => {
  it('geçerli satırı kabul eder, liste olmayanı reddeder', () => {
    expect(read([LINE])).toMatchObject({ value: [{}], paths: [] })
    expect(read(undefined).paths).toEqual(['lines'])
  })

  it('eksik alanın hatası satır sırasını taşır', () => {
    expect(read([LINE, {}]).paths).toEqual(expect.arrayContaining(['lines.1.variantId', 'lines.1.qty', 'lines.1.scrapPercent']))
  })

  it('satırsız belge tam değildir', () => {
    expect(bomProblems([])).toHaveLength(1)
    expect(bomProblems([LINE])).toEqual([])
  })
})
