/** Departmanlar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readDepartmentInput } from '../../application/department.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', parentId: 'kayit-1', managerId: 'kayit-1', costCenter: 'Örnek masraf merkezi kodu', isActive: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readDepartmentInput(r)
  return { value, issues: r.issues }
}

describe('hr · Departman girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name']))
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })
})
