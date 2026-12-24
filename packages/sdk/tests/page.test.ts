import { AuthorizationError } from '@atlas/kernel'
import { describe, expect, it } from 'vitest'
import { buildPage, readPage, type PageBlock, type PageDefinition } from '../src/index.ts'

const page = (...blocks: PageBlock[]): PageDefinition => ({
  id: 'overview',
  title: 'Genel bakış',
  module: 'Servis',
  sources: {
    'visit': {
      label: 'Ziyaretler',
      href: '/servis/visits',
      labels: ['no'],
      fields: [
        { name: 'no', label: 'No', kind: 'text' },
        { name: 'status', label: 'Durum', kind: 'enum', options: { open: 'Açık', done: 'Bitti' } },
        { name: 'partnerId', label: 'Cari', kind: 'ref', source: 'contacts.partner' },
        { name: 'dueOn', label: 'Termin', kind: 'date' },
        { name: 'amountTotal', label: 'Tutar', kind: 'number', digits: 2 },
      ],
    },
    'contacts.partner': { label: 'Cariler', labels: ['code', 'name'], fields: [] },
  },
  blocks,
})
const DATA = {
  'visit': [
    { id: 'a', no: 'Z1', status: 'open', partnerId: 'p1', dueOn: '2026-01-05', amountTotal: '10.10' },
    { id: 'b', no: 'Z2', status: 'open', partnerId: 'p2', dueOn: '2026-03-09', amountTotal: '1000.20' },
    { id: 'c', no: 'Z3', status: 'done', partnerId: 'p1', dueOn: null, amountTotal: '5' },
  ],
  'contacts.partner': [{ id: 'p1', code: 'C1', name: 'Ayşe' }, { id: 'p2', code: 'C2', name: 'Can' }],
}
const NOW = new Date('2026-02-10T09:00:00Z')
const props = (block: PageBlock, query = {}) => buildPage(page(block), DATA, query, NOW).nodes[0]!.props as Record<string, unknown>

describe('sayfa blokları', () => {
  it('kutucuk koşula uyanları sayar ya da toplar', () => {
    expect(props({ type: 'stat-card', source: 'visit' })).toMatchObject({ title: 'Ziyaretler', value: '3', href: '/servis/visits' })
    expect(props({ type: 'stat-card', source: 'visit', measure: 'amountTotal', where: [{ field: 'status', is: 'in', values: ['open'] }] }).value).toBe('1.010,30')
    expect(props({ type: 'stat-card', source: 'visit', where: [{ field: 'dueOn', is: 'past' }] }).value).toBe('1')
    expect(props({ type: 'stat-card', source: 'visit', where: [{ field: 'dueOn', is: 'empty' }] }).value).toBe('1')
    // Toplanamayan alan yanlış sayı vermez.
    expect(props({ type: 'stat-card', source: 'visit', measure: 'no' }).value).toBe('—')
  })

  it('tablo bağlı kaydı etiketiyle gösterir, sıralar, boşu sona atar, fazlasını listeye bağlar', () => {
    const t = props({ type: 'data-table', source: 'visit', columns: ['no', 'partnerId', 'dueOn'], sort: '-dueOn', limit: 2 })
    expect(t.rows).toEqual([
      { href: '/servis/visits/b', cells: ['Z2', 'C2 · Can', '09.03.2026'] },
      { href: '/servis/visits/a', cells: ['Z1', 'C1 · Ayşe', '05.01.2026'] },
    ])
    expect(t).toMatchObject({ total: 3, more: '/servis/visits' })
  })

  it('grafik tarih alanını aya, öbürlerini değere göre gruplar', () => {
    expect(props({ type: 'chart', source: 'visit', group: 'dueOn' })).toMatchObject({ type: 'column', items: [{ label: '01.2026' }, { label: '03.2026' }] })
    expect(props({ type: 'chart', source: 'visit', group: 'partnerId', measure: 'amountTotal' })).toMatchObject({
      title: 'Tutar, cari bazında',
      type: 'bar',
      items: [{ label: 'C2 · Can', text: '1.000,20' }, { label: 'C1 · Ayşe', text: '15,10' }],
    })
  })

  it('sayfa süzgeci aynı kaynağın bütün bloklarını süzer', () => {
    const p = page({ type: 'section', blocks: [{ type: 'form-field', source: 'visit', field: 'status' }] }, { type: 'stat-card', source: 'visit' }, { type: 'stat-card', source: 'contacts.partner' })
    const v = buildPage(p, DATA, { f_visit_status: 'done' }, NOW)
    expect(v.filtered).toBe(true)
    expect(v.nodes[0]!.children[0]!.props).toMatchObject({ value: 'done', options: [{ label: 'Tümü' }, { label: 'Açık' }, { label: 'Bitti' }] })
    expect([v.nodes[1]!.props.value, v.nodes[2]!.props.value]).toEqual(['1', '2'])
  })

  it('görme izni olmayan kaynak null okunur, bloğu boş kalır; başka hata yutulmaz', async () => {
    const data = await readPage({ visit: async () => { throw new AuthorizationError('yok') } })
    const [node] = buildPage(page({ type: 'stat-card', source: 'visit' }), data).nodes
    expect(node).toMatchObject({ denied: true, partial: '', props: {} })
    await expect(readPage({ visit: async () => { throw new Error('bozuk') } })).rejects.toThrow('bozuk')
  })
})
