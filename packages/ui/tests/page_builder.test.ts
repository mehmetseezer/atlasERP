import { describe, expect, it } from 'vitest'
// @ts-expect-error: tarayıcı betiği, tip bildirimi yok
import { registerPageBuilder } from '../js/components/page_builder.js'

const SOURCES = [
  {
    id: 'visit',
    label: 'Ziyaretler',
    fields: [
      { name: 'no', label: 'No', kind: 'text' },
      { name: 'status', label: 'Durum', kind: 'enum', options: { open: 'Açık' } },
      { name: 'dueOn', label: 'Termin', kind: 'date' },
      { name: 'amount', label: 'Tutar', kind: 'number' },
    ],
  },
  { id: 'part', label: 'Parçalar', fields: [{ name: 'code', label: 'Kod', kind: 'text' }] },
]
const PAGE = {
  version: 1,
  id: 'overview',
  title: 'Genel bakış',
  icon: 'ti ti-gauge',
  blocks: [
    {
      type: 'section',
      title: 'Özet',
      columns: 4,
      blocks: [
        { type: 'stat-card', source: 'visit', title: 'Açık', where: [{ field: 'status', is: 'in', values: ['open'] }, { field: 'dueOn', is: 'past' }] },
        { type: 'stat-card', span: 2, source: 'visit', measure: 'amount', icon: 'ti ti-gauge', color: 'blue' },
        { type: 'form-field', source: 'visit', field: 'status', label: 'Durum' },
      ],
    },
    { type: 'section', columns: 2, blocks: [{ type: 'data-table', source: 'visit', columns: ['no', 'dueOn'], sort: '-dueOn', limit: 5 }, { type: 'chart', source: 'visit', group: 'dueOn', limit: 6 }] },
    { type: 'static', block: 'alert', props: { variant: 'info', message: 'Not' } },
  ],
}

function open(page?: object) {
  let factory: (() => any) | undefined
  registerPageBuilder({ data: (_name: string, f: () => any) => (factory = f) })
  const e = factory!()
  e.$root = { dataset: { state: JSON.stringify({ module: 'servis', sources: SOURCES, palette: {}, page }) } }
  e.$refs = {}
  e.init()
  return e
}
const types = (blocks: any[]): any[] => blocks.map((b) => (b.blocks ? types(b.blocks) : b.block || b.type))

describe('sayfa tasarımı', () => {
  it('açılıp değiştirilmeden kaydedilen sayfa aynı kalır', () => {
    expect(open(PAGE).payload()).toEqual(PAGE)
  })

  it('blok seçili bölüme ya da seçili bloğun arkasına eklenir; veri bloğu geçerli başlar', () => {
    const e = open(PAGE)
    e.at = '1'
    e.add('chart')
    expect(e.at).toBe('1.2')
    expect(e.block(e.node)).toEqual({ type: 'chart', source: 'visit', group: 'status', limit: 12 })
    e.at = '0.0'
    e.add('divider')
    expect(types(e.blocks)).toEqual([['stat-card', 'divider', 'stat-card', 'form-field'], ['data-table', 'chart', 'chart'], 'alert'])
  })

  it('taşınan blok seçili kalır; bölüm taşınınca hedef yol kaymaz', () => {
    const e = open(PAGE)
    e.relocate('0.', 1, '1.', 0)
    expect(types(e.blocks)).toEqual([['stat-card', 'form-field'], ['stat-card', 'data-table', 'chart'], 'alert'])
    expect(e.at).toBe('1.0')
    // İlk bölüm ikincinin içine: ikinci bölümün yolu 1 iken 0 olur.
    e.relocate('', 0, '1.', 1)
    expect(types(e.blocks)).toEqual([['stat-card', ['stat-card', 'form-field'], 'data-table', 'chart'], 'alert'])
    expect(e.at).toBe('0.1')
    // Bölüm kendi içine taşınamaz.
    expect(e.homes.map((h: any) => h.value)).toEqual(['', '0.'])
  })

  it('kaynak değişince eski alan seçimleri ve koşullar kalmaz', () => {
    const e = open(PAGE)
    e.at = '1.0'
    e.node.source = 'part'
    e.sourceChanged()
    expect(e.block(e.node)).toEqual({ type: 'data-table', source: 'part', columns: ['code'], limit: 5 })
    e.at = '0.0'
    e.duplicate()
    expect(e.block(e.node)).toEqual(PAGE.blocks[0]!.blocks![0])
    e.drop()
    expect(types(e.blocks)[0]).toHaveLength(3)
  })
})
