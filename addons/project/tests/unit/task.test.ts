/** Görevler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTaskInput } from '../../application/task.ts'

const VALID = { name: 'Örnek görev', projectId: 'kayit-1', parentId: 'kayit-1', statusId: 'kayit-1', assigneeId: 'kayit-1', priority: 'low', plannedStart: '2026-01-31', plannedEnd: '2026-01-31', estimateHours: '12,5', billable: true, description: 'Örnek açıklama' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readTaskInput(r)
  return { value, issues: r.issues }
}

describe('project · Görev girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name', 'projectId', 'priority']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, estimateHours: '12,5' }).value.estimateHours).toBe('12.5')
    expect(read({ ...VALID, estimateHours: 'abc' }).issues.map((i) => i.path)).toContain('estimateHours')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, priority: 'listede-yok!' }).issues.map((i) => i.path)).toContain('priority')
  })
})
