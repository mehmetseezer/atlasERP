import { describe, expect, it } from 'vitest'
import { joinRows, ownRows, type PageJoin } from '../src/page-join.ts'
import { buildPage, type PageBlock, type PageDefinition } from '../src/index.ts'

const DATA = {
  order: [
    { id: 'o1', no: 'S1', partnerId: 'p1', total: '100.10' },
    { id: 'o2', no: 'S2', partnerId: 'p2', total: '50' },
    { id: 'o3', no: 'S3', partnerId: null, total: '7' },
  ],
  partner: [{ id: 'p1', name: 'Ayşe', city: 'Ankara' }, { id: 'p2', name: 'Can', city: 'İzmir' }],
  invoice: [{ id: 'i1', orderId: 'o1', no: 'F1', amount: '60', date: '2026-01-05' }, { id: 'i2', orderId: 'o1', no: 'F2', amount: '40.10', date: '2026-02-05' }],
}
const JOIN: PageJoin = {
  from: 'order',
  links: [
    { as: 'partner', source: 'partner', from: 'partnerId', to: 'id' },
    { as: 'invoice', source: 'invoice', from: 'id', to: 'orderId' },
  ],
}
const page = (block: PageBlock, join = JOIN): PageDefinition => ({
  id: 'q',
  title: 'Sorgu',
  module: 'Satış',
  sources: {
    q: {
      label: 'Sorgu',
      href: '/sales/orders',
      labels: ['no'],
      fields: [
        { name: 'no', label: 'No', kind: 'text' },
        { name: 'total', label: 'Tutar', kind: 'number', digits: 2 },
        { name: 'partner.name', label: 'Cari: Ad', kind: 'text' },
        { name: 'partner.city', label: 'Cari: İl', kind: 'text' },
        { name: 'invoice.no', label: 'Fatura: No', kind: 'text' },
        { name: 'invoice.amount', label: 'Fatura: Tutar', kind: 'number', digits: 2 },
        { name: 'invoice.date', label: 'Fatura: Tarih', kind: 'date' },
      ],
    },
  },
  joins: { q: join },
  blocks: [block],
})
const node = (block: PageBlock, data: object = DATA, join = JOIN) => buildPage(page(block, join), data as typeof DATA).nodes[0]!
const cells = (block: PageBlock, join = JOIN) => (node(block, DATA, join).props.rows as Array<{ cells: string[] }>).map((r) => r.cells)
const LIST = { type: 'data-table', source: 'q', columns: ['no', 'partner.name', 'invoice.no'] } as const

describe('birleşik kaynak', () => {
  it('karşılığı olmayan satır kalır, istenirse çıkar; birden çok karşılık satırı yineler', () => {
    expect(cells(LIST)).toEqual([['S1', 'Ayşe', 'F1'], ['S1', 'Ayşe', 'F2'], ['S2', 'Can', ''], ['S3', '', '']])
    const required = { ...JOIN, links: [JOIN.links[0]!, { ...JOIN.links[1]!, required: true }] }
    expect(cells(LIST, required)).toEqual([['S1', 'Ayşe', 'F1'], ['S1', 'Ayşe', 'F2']])
  })

  it('boş anahtarlar birbirine eşlenmez', () => {
    const join = { from: 'order', links: [{ as: 'other', source: 'order', from: 'partnerId', to: 'partnerId', required: true }] }
    expect(joinRows(join, DATA)!.map((r) => r.no)).toEqual(['S1', 'S2'])
  })

  it('yinelenen kaydın tutarı bir kez toplanır', () => {
    const value = (measure: string) => node({ type: 'stat-card', source: 'q', measure }).props.value
    expect(value('total')).toBe('157,10')
    expect(value('invoice.amount')).toBe('100,10')
    expect(ownRows(JOIN, 'total', joinRows(JOIN, DATA)!)).toHaveLength(3)
  })

  it('görülemeyen tek tablo bütün sorguyu gizler', () => {
    expect(node(LIST, { ...DATA, invoice: null })).toMatchObject({ denied: true, props: {} })
  })

  it('sınırı aşan birleşim eksik sonuç yerine uyarı gösterir', () => {
    expect(joinRows(JOIN, DATA, 3)).toBeUndefined()
    const many = Array.from({ length: 300 }, (_, i) => ({ id: `x${i}`, key: 'aynı' }))
    const join = { from: 'order', links: [{ as: 'b', source: 'order', from: 'key', to: 'key' }] }
    const found = node({ type: 'stat-card', source: 'q' }, { order: many }, join)
    expect(found.problem).toContain('50.000')
    expect(found.partial).toBe('')
  })
})

describe('özet tablo', () => {
  it('gruplar, hesaplar ve genel toplamı yazar; boş grup sondadır', () => {
    const props = node({ type: 'summary', source: 'q', groups: ['partner.city'], values: [{}, { field: 'total' }, { field: 'invoice.amount', calc: 'max' }] }).props
    expect(props).toMatchObject({
      heads: [{ label: 'Cari: İl' }, { label: 'Kayıt sayısı', num: true }, { label: 'Tutar' }, { label: 'Fatura: Tutar (en yüksek)' }],
      rows: [{ cells: ['Ankara', '2', '100,10', '60,00'] }, { cells: ['İzmir', '1', '50,00', '—'] }, { cells: ['Belirtilmemiş', '1', '7,00', '—'] }],
      foot: ['Toplam', '4', '157,10', '60,00'],
    })
  })

  it('tarih döneme iner; ilk hesaba göre sıralanır, sınırı aşan gruplar söylenir', () => {
    expect(cells({ type: 'summary', source: 'q', groups: ['invoice.date', 'partner.name'], values: [{ field: 'invoice.amount' }] }).slice(0, 2)).toEqual([['01.2026', 'Ayşe', '60,00'], ['02.2026', 'Ayşe', '40,10']])
    const props = node({ type: 'summary', source: 'q', groups: ['no'], values: [{ field: 'total' }], ranked: true, limit: 2 }).props
    expect((props.rows as Array<{ cells: string[] }>).map((r) => r.cells[0])).toEqual(['S1', 'S2'])
    expect(props.note).toContain('3 gruptan ilk 2')
  })
})
