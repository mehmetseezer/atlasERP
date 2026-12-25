/** Kontrol listeleri: satır doğrulaması, tutar ve toplamlar (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readChecklistLines } from '../../application/checklist-line.ts'
import { checklistProblems } from '../../domain/checklist.ts'

const LINE = { question: 'Örnek kontrol', kind: 'yes_no', mandatory: true, unit: 'Örnek birim', minValue: '2', maxValue: '2' } as const

const read = (lines: unknown) => {
  const r = new InputReader({})
  const value = readChecklistLines({ lines }, r)
  return { value, paths: r.issues.map((i) => i.path) }
}

describe('maintenance · Kontrol listesi satırları', () => {
  it('geçerli satırı kabul eder, liste olmayanı reddeder', () => {
    expect(read([LINE])).toMatchObject({ value: [{}], paths: [] })
    expect(read(undefined).paths).toEqual(['lines'])
  })

  it('eksik alanın hatası satır sırasını taşır', () => {
    expect(read([LINE, {}]).paths).toEqual(expect.arrayContaining(['lines.1.question', 'lines.1.kind']))
  })

  it('satırsız belge tam değildir', () => {
    expect(checklistProblems([])).toHaveLength(1)
    expect(checklistProblems([LINE])).toEqual([])
  })
})
