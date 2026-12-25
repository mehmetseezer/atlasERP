/** Kategoriler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readCategoryInput } from '../../application/category.ts'

const VALID = { name: 'Örnek kategori', parentId: 'kayit-1', defaultTeamId: 'kayit-1', defaultPriority: 'low', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readCategoryInput(r)
  return { value, issues: r.issues }
}

describe('helpdesk · Kategori girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, defaultPriority: 'listede-yok!' }).issues.map((i) => i.path)).toContain('defaultPriority')
  })
})
