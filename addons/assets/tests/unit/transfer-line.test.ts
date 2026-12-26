/** Kıymet transferleri: satır doğrulaması, tutar ve toplamlar (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTransferLines } from '../../application/transfer-line.ts'
import { transferProblems } from '../../domain/transfer.ts'

const LINE = { assetId: 'kayit-1', note: 'Örnek not' } as const

const read = (lines: unknown) => {
  const r = new InputReader({})
  const value = readTransferLines({ lines }, r)
  return { value, paths: r.issues.map((i) => i.path) }
}

describe('assets · Kıymet transferi satırları', () => {
  it('geçerli satırı kabul eder, liste olmayanı reddeder', () => {
    expect(read([LINE])).toMatchObject({ value: [{}], paths: [] })
    expect(read(undefined).paths).toEqual(['lines'])
  })

  it('eksik alanın hatası satır sırasını taşır', () => {
    expect(read([LINE, {}]).paths).toEqual(expect.arrayContaining(['lines.1.assetId']))
  })

  it('satırsız belge tam değildir', () => {
    expect(transferProblems([])).toHaveLength(1)
    expect(transferProblems([LINE])).toEqual([])
  })
})
