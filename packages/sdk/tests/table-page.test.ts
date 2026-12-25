import { describe, expect, it } from 'vitest'
import { matchesAny, pageGrid, pageInput, pageRequest, tablePage, type TableQuery } from '../src/index.ts'

type Row = { id: string; name: string; owner_id: string | null }
const FIELDS = [
  { value: 'name', label: 'Ad' },
  {
    value: 'ownerId',
    label: 'Sahip',
    options: [
      { value: 'u1', label: 'İnci' },
      { value: 'u2', label: 'Işık' },
    ],
  },
]

/** Toplamı sabit tablo; sorguyu kaydeder. */
function table(total: number) {
  const seen: Array<TableQuery<Row>> = []
  return {
    seen,
    total: async () => total,
    select: async (q: TableQuery<Row>) => {
      seen.push(q)
      return [{ id: '1', name: 'a', owner_id: null }]
    },
  }
}

describe('veritabanında sayfalanan liste', () => {
  it('istek adres çubuğundan okunur; geçersiz değerler varsayılana döner', () => {
    expect(pageRequest({}, FIELDS)).toEqual({ page: 1, perPage: 50 })
    expect(pageRequest({ page: '-3', perPage: '7', q: ' ' }, FIELDS)).toEqual({ page: 1, perPage: 50 })
    expect(pageRequest({ qf: 'yok', q: ' a ', page: '2', perPage: '15', mine: '1' }, FIELDS)).toEqual({
      page: 2,
      perPage: 15,
      field: 'name',
      term: 'a',
      mine: true,
    })
    expect(pageRequest({ qf: 'ownerId', q: 'ışı' }, FIELDS)).toMatchObject({ field: 'ownerId', ids: ['u2'] })
  })
  it('sorgu girdisi doğrulanır; eşleşen kayıt yoksa boş kimlik listesi korunur', () => {
    expect(pageInput({ grid: pageRequest({ qf: 'ownerId', q: 'zzz' }, FIELDS) }).grid.ids).toEqual([])
    expect(() => pageInput({ grid: { page: 0, perPage: 5000 } })).toThrow('Geçersiz girdi')
  })
  it('sınır dışı sayfa son sayfaya çekilir; sıralamaya id eklenir', async () => {
    const t = table(120)
    const found = await tablePage<Row>(t, { orderBy: [['name', 'desc']] }, { page: 9, perPage: 50 }, { name: 'name' })
    expect(found).toMatchObject({ total: 120, page: 3 })
    expect(t.seen[0]).toMatchObject({
      limit: 50,
      offset: 100,
      orderBy: [
        ['name', 'desc'],
        ['id', 'desc'],
      ],
    })
    expect(pageGrid({ page: 9, perPage: 50 }, found, FIELDS, (r) => r.id).grid.pagination).toMatchObject({
      currentPage: 3,
      lastPage: 3,
      hasNextPage: false,
    })
  })
  it('arama görme kuralına eklenir, yerine geçmez', async () => {
    const t = table(1)
    await tablePage<Row>(
      t,
      { anyOf: [[{ owner_id: 'u1' }]] },
      { page: 1, perPage: 50, field: 'name', term: 'a' },
      { name: 'name' }
    )
    await tablePage<Row>(t, {}, { page: 1, perPage: 50, field: 'ownerId', term: 'z', ids: [] }, { ownerId: 'owner_id' })
    expect(t.seen.map((q) => q.anyOf)).toEqual([
      [[{ owner_id: 'u1' }], [{ name: { startsWith: 'a' } }]],
      [[{ owner_id: { in: [] } }]],
    ])
  })
  it('kayıt kuralı tek kayıtta aynı sonucu verir', () => {
    const rule = [{ owner_id: null }, { owner_id: { in: ['u1'] } }]
    expect([null, 'u1', 'u2'].map((owner_id) => matchesAny<Row>(rule, { owner_id }))).toEqual([true, true, false])
    expect(matchesAny<Row>([], { owner_id: null })).toBe(false)
    expect(matchesAny<Row>([{}], { owner_id: 'x' })).toBe(true)
    expect(matchesAny<Row>([{ owner_id: { notIn: ['u1'] } }], { owner_id: null })).toBe(true)
  })
})
