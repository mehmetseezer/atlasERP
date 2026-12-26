import { describe, expect, it } from 'vitest'
import { WORKSPACE_ROWS, workspaceList, workspacePeriod } from '../src/workspace.ts'

describe('workspaceList', () => {
  const list = (n: number, count?: number) =>
    workspaceList('late', 'Gecikenler', ['Sipariş', '#Gün'], Array.from({ length: n }, (_, i) => i), (i) => ({ href: `/o/${i}`, cells: [`S-${i}`, String(i)] }), { empty: 'Yok.', ...(count === undefined ? {} : { count }) })

  it('ilk satırları gösterir, sayaç bütün kayıtları sayar', () => {
    expect(list(25).rows).toHaveLength(WORKSPACE_ROWS)
    expect(list(25).count).toBe(25)
    expect(list(10, 140).count).toBe(140)
  })

  it('# ile başlayan başlık sayı sütunudur', () => {
    expect(list(1).heads).toEqual([{ text: 'Sipariş' }, { text: 'Gün', num: true }])
  })
})

describe('workspacePeriod', () => {
  it('dönemin ilk gününü verir; bugün de sayılır', () => {
    expect(workspacePeriod('7', '2026-03-03').from).toBe('2026-02-25')
    expect(workspacePeriod('year', '2026-03-03').from).toBe('2026-01-01')
  })

  it('boş ve tanınmayan değerde süzmez', () => {
    for (const raw of [undefined, '', '12', ['7']]) {
      const { filter, from } = workspacePeriod(raw, '2026-03-03')
      expect(from).toBe('')
      expect(filter.value).toBe('')
    }
  })
})
