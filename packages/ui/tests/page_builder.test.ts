import { describe, expect, it } from 'vitest'
// @ts-expect-error: tarayıcı betiği, tip bildirimi yok
import { registerPageBuilder } from '../js/components/page_builder.js'
// @ts-expect-error: tarayıcı betiği, tip bildirimi yok
import { heightOf, listUnder, placeIn } from '../js/components/page_drop.js'
// @ts-expect-error: tarayıcı betiği, tip bildirimi yok
import { runPageScripts, stopPageScripts } from '../js/modules/page_scripts.js'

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

describe('sayfa adı', () => {
  it('yeni sayfada kodu belirler, sonradan değişince kod kalır; adsız sayfa kaydedilmez', () => {
    const e = open()
    let previews = 0
    e.preview = () => previews++
    e.review()
    expect([previews, e.error]).toEqual([0, 'Kaydetmeden önce sayfaya bir ad verin.'])
    e.head.title = 'Satış Özeti'
    e.titleChanged()
    e.review()
    expect([previews, e.payload().id, e.payload().title]).toEqual([1, 'satis-ozeti', 'Satış Özeti'])
    const known = open(PAGE)
    known.head.title = 'Yeni ad'
    known.titleChanged()
    expect(known.payload()).toMatchObject({ id: 'overview', title: 'Yeni ad' })
  })
})

describe('bırakma yeri', () => {
  const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height })
  // Üç kolonlu bölüm: ilk satırda iki kısa blok, ikinci satırda satırı kaplayan tablo
  const list = { rect: box(0, 0, 600, 300), cells: [box(0, 0, 190, 60), box(205, 0, 190, 60), box(0, 72, 600, 200)] }

  it('yan yana bloklarda sola ya da sağa, satırı kaplayan blokta üste ya da alta bırakılır', () => {
    const at = (x: number, y: number) => placeIn(list, x, y).index
    expect([at(20, 30), at(180, 30), at(380, 30), at(300, 100), at(300, 260), at(20, 295)]).toEqual([0, 1, 2, 2, 3, 3])
    // Satırın sağındaki boşluk son bloğun arkasıdır.
    expect(at(580, 30)).toBe(2)
    expect(placeIn(list, 180, 30).line).toMatchObject({ width: 3, height: 60 })
    expect(placeIn(list, 300, 260).line).toMatchObject({ width: 600, height: 3 })
    expect(placeIn({ rect: list.rect, cells: [] }, 5, 5)).toMatchObject({ index: 0, empty: true })
  })

  it('iç içe listede en içteki seçilir; bölümün kenarı üst listeye aittir', () => {
    const lists = [{ path: '', rect: box(0, 0, 600, 600) }, { path: '0.', rect: box(10, 10, 580, 100) }, { path: '0.1.', rect: box(300, 20, 200, 80) }]
    expect([listUnder(lists, 350, 50), listUnder(lists, 50, 50), listUnder(lists, 5, 50), listUnder(lists, 700, 50)].map((l: any) => l?.path)).toEqual(['0.1.', '0.', '', undefined])
    expect(heightOf(open(PAGE).blocks[0])).toBe(1)
    expect(heightOf(open(PAGE).blocks[2])).toBe(0)
  })
})

describe('palet', () => {
  const item = (id: string, type: string, given = {}) => ({ id, label: id, icon: '', type, given })
  const GROUPS = [
    { title: 'Yerleşim', items: [item('tabs', 'section', { look: 'tabs', blocks: [{ type: 'section', title: 'Bir', blocks: [] }] }), { id: 'heading', label: 'Başlık', icon: '' }] },
    { title: 'Veri', items: [item('progress', 'progress'), item('line', 'chart', { look: 'line' }), item('board', 'board'), item('time', 'records', { look: 'timeline' }), item('calendar', 'calendar')] },
  ]
  const e = open(undefined)
  e.$root.dataset.state = JSON.stringify({ module: 'servis', sources: [SOURCES[1], SOURCES[0]], groups: GROUPS, looks: { line: { needs: ['date'] } } })
  e.init()
  const made = (id: string) => e.block(e.make(id))

  it('öğe, isteyen türden alanı olan kaynakla ve geçerli ayarlarla başlar', () => {
    expect(made('tabs')).toEqual({ type: 'section', look: 'tabs', columns: 1, blocks: [{ type: 'section', title: 'Bir', columns: 1, blocks: [] }] })
    expect(made('heading')).toEqual({ type: 'static', block: 'heading', props: { text: 'Başlık' } })
    expect(made('line')).toMatchObject({ source: 'visit', look: 'line', group: 'dueOn' })
    expect(made('board')).toMatchObject({ source: 'visit', group: 'status', main: 'no' })
    expect(made('calendar')).toEqual({ type: 'calendar', source: 'visit', date: 'dueOn', main: 'no' })
    expect(made('time')).toMatchObject({ source: 'part', main: 'code', look: 'timeline' })
    expect(made('progress').where).toEqual([{ field: 'code', is: 'filled' }])
  })

  it('arama Türkçe harfleri tanır', () => {
    e.find = 'BAŞLIK'
    expect([e.matches('Başlık'), e.group(['Tablo']), e.group(['Tablo', 'Başlık'])]).toEqual([true, false, true])
  })
})

describe('stil ve kod', () => {
  it('kod yazılan öğe ad alır, kopyası başka adla gelir', () => {
    const e = open(PAGE)
    e.at = '0'
    e.node.css = 'color: red;'
    e.codeChanged()
    e.node.style.padding = 'medium'
    expect(e.block(e.node)).toMatchObject({ name: 'section-1', css: 'color: red;', style: { padding: 'medium' } })
    e.duplicate()
    expect([e.at, e.node.name, e.node.css]).toEqual(['1', 'section-2', 'color: red;'])
    e.node.style.padding = ''
    expect(e.block(e.node).style).toBeUndefined()
    expect(e.blocks[0].style.padding).toBe('medium')
  })

  it('betikler öğesiyle çalışır; biri hata verince öbürleri sürer, çıkınca signal kesilir', async () => {
    const seen: unknown[] = []
    const host = { dataset: { pageScript: '/a.js' }, querySelector: (s: string) => (s.includes('yok') ? null : s) }
    const error = console.error
    const errors: unknown[] = []
    console.error = (...args: unknown[]) => errors.push(args[0])
    let signal: AbortSignal | undefined
    await runPageScripts(host, async () => ({
      default: { bozuk: async () => { throw new Error('x') }, yok: async () => seen.push('yok'), ozet: async (el: string, s: AbortSignal) => { signal = s; seen.push(el) } },
    }))
    console.error = error
    expect(seen).toEqual(['[data-el="ozet"]'])
    expect(errors).toEqual(['"bozuk" öğesinin betiği hata verdi.'])
    expect(signal!.aborted).toBe(false)
    stopPageScripts()
    expect(signal!.aborted).toBe(true)
  })
})
