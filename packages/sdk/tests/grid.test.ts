import { describe, expect, it } from 'vitest'
import { gridPage } from '../src/index.ts'

const rows = Array.from({ length: 120 }, (_, i) => ({ no: `F-${String(i + 1).padStart(3, '0')}`, name: i % 2 ? 'Işık Ltd' : 'İnci A.Ş.' }))
const fields = [{ value: 'no', label: 'No' }, { value: 'name', label: 'Ad' }]

describe('liste sayfası', () => {
  it('varsayılan 50 satır; sayfa sınır içinde tutulur', () => {
    const { rows: page, grid } = gridPage({ page: '9' }, rows, fields)
    expect(page.map((r) => r.no)).toEqual(rows.slice(100).map((r) => r.no))
    expect(grid.pagination).toEqual({ total: 120, perPage: 50, currentPage: 3, lastPage: 3, hasPrevPage: true, hasNextPage: false })
    expect(gridPage({ page: '-1', perPage: '7' }, rows, fields).grid.pagination).toMatchObject({ currentPage: 1, perPage: 50 })
  })
  it('seçilen alanda "ile başlar" süzer; Türkçe büyük küçük harf ayrılmaz', () => {
    expect(gridPage({ qf: 'name', q: 'ışık' }, rows, fields).grid.total).toBe(60)
    expect(gridPage({ qf: 'name', q: 'inci' }, rows, fields).grid.total).toBe(60)
    expect(gridPage({ qf: 'name', q: 'Ltd' }, rows, fields).grid).toMatchObject({ total: 0, shown: true, emptyText: 'Filtreye uyan kayıt yok.' })
    expect(gridPage({ qf: 'yok', q: 'f-00' }, rows, fields).grid.total).toBe(9)
  })
  it('kayıt yoksa boş durum, küçük listede sayfalama yok', () => {
    expect(gridPage({}, [], fields).grid.shown).toBe(false)
    expect(gridPage({}, rows.slice(0, 15), fields).grid.pagination).toBeUndefined()
  })
})
