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
    expect(props({ type: 'chart', source: 'visit', group: 'dueOn' })).toMatchObject({ type: 'column', items: [{ label: '01.2026' }, { label: '02.2026', value: 0 }, { label: '03.2026' }] })
    expect(props({ type: 'chart', source: 'visit', group: 'partnerId', measure: 'amountTotal' })).toMatchObject({
      title: 'Tutar, cari bazında',
      type: 'bar',
      items: [{ label: 'C2 · Can', text: '1.000,20' }, { label: 'C1 · Ayşe', text: '15,10' }],
    })
  })

  it('kırılım seri olur; ortalamada kayıtsız ay sıfır sayılmaz', () => {
    expect(props({ type: 'chart', source: 'visit', group: 'partnerId', split: 'status' })).toMatchObject({
      type: 'stacked-bar',
      series: [{ name: 'Açık', values: expect.any(Array) }, { name: 'Bitti', values: expect.any(Array) }],
    })
    const average = props({ type: 'chart', source: 'visit', group: 'dueOn', measure: 'amountTotal', calc: 'avg' })
    expect(average).toMatchObject({ additive: false, items: [{ label: '01.2026', value: 10.1 }, { label: '03.2026', value: 1000.2 }] })
  })

  it('dağılım grafikleri kayıtların kendisinden çizilir', () => {
    const block = { type: 'chart', source: 'visit', group: 'partnerId', measure: 'amountTotal' } as const
    const bins = props({ ...block, look: 'histogram' }).items as { value: number }[]
    expect(bins.reduce((n, b) => n + b.value, 0)).toBe(3)
    expect((props({ ...block, look: 'boxplot' }).boxes as unknown[])[0]).toMatchObject({ label: 'C1 · Ayşe', values: [5, 6.275, 7.55, 8.825, 10.1] })
    expect((props({ ...block, look: 'scatter', against: 'amountTotal' }).points as unknown[])[0]).toMatchObject({ x: 10.1, y: 10.1, href: '/servis/visits/a' })
    expect(props({ ...block, look: 'gauge', target: 2000 })).toMatchObject({ target: 2000, items: [{ value: 1015.3 }] })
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

describe('zengin bloklar', () => {
  const where = [{ field: 'status', is: 'in', values: ['open'] }] as const
  it('kutucuk ortalama, en düşük ve en yüksek değeri verir', () => {
    const stat = (calc: 'avg' | 'min' | 'max') => props({ type: 'stat-card', source: 'visit', measure: 'amountTotal', calc }).value
    expect([stat('avg'), stat('min'), stat('max')]).toEqual(['338,43', '5,00', '1.000,20'])
    expect(buildPage(page({ type: 'stat-card', source: 'visit', measure: 'amountTotal', calc: 'avg' }), { visit: [] }, {}, NOW).nodes[0]!.props.value).toBe('—')
  })

  it('oran koşula uyanların payıdır; kayıt yokken sıfırdır', () => {
    expect(props({ type: 'progress', source: 'visit', where })).toMatchObject({ value: 67, max: 100 })
    expect(props({ type: 'progress', source: 'visit', measure: 'amountTotal', where: [{ field: 'no', is: 'in', values: ['Z2'] }] }).value).toBe(99)
    expect(buildPage(page({ type: 'progress', source: 'visit', where }), { visit: [] }, {}, NOW).nodes[0]!.props.value).toBe(0)
  })

  it('ileri tarih ve sayı koşulları', () => {
    const count = (is: 'future' | 'within' | 'gte' | 'lte', field: string, ...values: string[]) => props({ type: 'stat-card', source: 'visit', where: [{ field, is, values }] }).value
    // Bugün 10 Şubat, termin 9 Mart: 27 gün.
    expect([count('future', 'dueOn'), count('within', 'dueOn', '27'), count('within', 'dueOn', '26')]).toEqual(['1', '1', '0'])
    expect([count('gte', 'amountTotal', '10.10'), count('lte', 'amountTotal', '10.10')]).toEqual(['2', '2'])
  })

  it('kayıt listesi, pano ve takvim kaydı açar', () => {
    expect(props({ type: 'records', source: 'visit', look: 'timeline', main: 'no', detail: 'partnerId', badge: 'status', date: 'dueOn', sort: '-dueOn', limit: 1 })).toMatchObject({
      look: 'timeline',
      items: [{ href: '/servis/visits/b', main: 'Z2', detail: 'C2 · Can', badge: 'Açık', date: '09.03.2026' }],
      more: '/servis/visits',
    })
    expect(props({ type: 'board', source: 'visit', group: 'status', main: 'no', measure: 'amountTotal', limit: 1 }).columns).toMatchObject([
      { label: 'Açık', count: 2, total: '1.010,30', cards: [{ main: 'Z1' }], hidden: 1 },
      { label: 'Bitti', count: 1, hidden: 0 },
    ])
    const calendar = props({ type: 'calendar', source: 'visit', date: 'dueOn', main: 'no' }, { ay: '2026-03', f_visit_status: 'open' })
    expect(calendar).toMatchObject({ month: '2026-03', items: [{ date: '2026-03-09', title: 'Z2' }], next: '?f_visit_status=open&ay=2026-04' })
    expect(props({ type: 'calendar', source: 'visit', date: 'dueOn', main: 'no' }, { ay: 'x' }).month).toBe('2026-02')
  })

  it('grafik türü ve dönemi seçilir', () => {
    expect(props({ type: 'chart', source: 'visit', group: 'dueOn', look: 'line', period: 'year' })).toMatchObject({ type: 'line', items: [{ label: '2026', value: 2 }] })
    expect(props({ type: 'chart', source: 'visit', group: 'status', look: 'donut' }).type).toBe('donut')
  })
})
