/** Görev bağımlılıkları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTaskLinkInput } from '../../application/task-link.ts'

const VALID = { fromTaskId: 'kayit-1', toTaskId: 'kayit-1', lagDays: 3 }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readTaskLinkInput(r)
  return { value, issues: r.issues }
}

describe('project · Görev bağımlılığı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['fromTaskId', 'toTaskId', 'lagDays']))
  })
})
