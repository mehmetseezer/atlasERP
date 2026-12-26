import { describe, expect, it } from 'vitest'
// @ts-expect-error: tarayıcı betiği, tip bildirimi yok
import { registerQueryDesigner, suggestLinks } from '../js/components/query_designer.js'

const text = (name: string, label = name) => ({ name, label, kind: 'text' })
const partner = { name: 'partnerId', label: 'Cari', kind: 'ref', source: 'contacts.partner' }
const SOURCES = [
  { id: 'order', label: 'Siparişler', fields: [text('no', 'No'), partner, { name: 'total', label: 'Tutar', kind: 'number' }, { name: 'date', label: 'Tarih', kind: 'date' }] },
  { id: 'contacts.partner', label: 'Cariler: Cari', fields: [text('name', 'Ad'), text('city', 'İl')] },
  { id: 'finance.invoice', label: 'Finans: Fatura', fields: [text('no', 'No'), partner, text('source.id'), { name: 'amount', label: 'Tutar', kind: 'number' }] },
  { id: 'note', label: 'Notlar', fields: [text('order', 'Sipariş no')] },
]
function open(page?: object) {
  let factory: (() => any) | undefined
  registerQueryDesigner({ data: (_name: string, f: () => any) => (factory = f) })
  const e = factory!()
  e.$root = { dataset: { state: JSON.stringify({ module: 'sales', sources: SOURCES, looks: { bar: { label: 'Çubuk' }, gauge: { label: 'Gösterge', needs: ['target'] } }, page }) } }
  e.$refs = {}
  e.init()
  return e
}
const table = (as: string, source: string) => ({ as, source, label: source })

describe('bağlantı önerisi', () => {
  it('kaydın gösterdiği tabloyu, onu göstereni, kaynağını ve ortak cariyi bulur', () => {
    const links = (tables: object[], source: string) => suggestLinks(tables, source, SOURCES).map((x: any) => [x.from, x.to, x.many])
    expect(links([table('', 'order')], 'contacts.partner')).toEqual([['partnerId', 'id', false]])
    expect(links([table('', 'contacts.partner')], 'order')).toEqual([['id', 'partnerId', true]])
    expect(links([table('', 'order')], 'finance.invoice')).toEqual([['id', 'source.id', true], ['partnerId', 'partnerId', true]])
    expect(links([table('', 'order'), table('invoice', 'finance.invoice')], 'contacts.partner')).toContainEqual(['invoice.partnerId', 'id', false])
    // Siparişin faturası, aynı carinin bütün faturalarından önce gelir.
    expect(links([table('', 'order'), table('partner', 'contacts.partner')], 'finance.invoice')[0]).toEqual(['id', 'source.id', true])
    expect(links([table('', 'contacts.partner')], 'finance.invoice')).toEqual([['id', 'partnerId', true]])
    expect(links([table('', 'order')], 'note')).toEqual([])
  })
})

describe('sorgu tasarımcısı', () => {
  const start = () => {
    const e = open()
    e.start('order')
    e.head.title = 'Sipariş ve cari'
    e.titleChanged()
    e.add('contacts.partner')
    return e
  }

  it('seçilen tablolardan birleşik kaynaklı sayfa çıkar', () => {
    const e = start()
    e.asks = ['partner.city']
    expect(e.payload()).toEqual({
      version: 1,
      id: 'siparis-ve-cari',
      title: 'Sipariş ve cari',
      joins: [{ id: 'birlesik-sorgu', label: 'Sipariş ve cari', from: 'order', links: [{ as: 'partner', source: 'contacts.partner', from: 'partnerId', to: 'id', label: 'Cari' }] }],
      blocks: [
        { type: 'section', columns: 4, blocks: [{ type: 'form-field', source: 'birlesik-sorgu', field: 'partner.city' }] },
        { type: 'data-table', source: 'birlesik-sorgu', columns: ['no', 'partnerId', 'date', 'total', 'partner.name'], limit: 50 },
      ],
    })
  })

  it('liste, rapor ve grafik açılıp değiştirilmeden kaydedilince aynı kalır', () => {
    for (const view of ['list', 'report', 'chart']) {
      const e = start()
      Object.assign(e, { view, sort: 'total', descending: true, asks: ['partner.city'], ranked: true })
      e.addCondition()
      Object.assign(e.where[0], { field: 'total', is: 'gte', values: ['10,5'] })
      const saved = JSON.parse(JSON.stringify(e.payload()))
      const again = open(saved)
      expect(again.payload()).toEqual(saved)
      expect(again).toMatchObject({ view, foreign: false })
    }
  })

  it('sayfa tasarımında eklenen öğe burada silinmez; sorgu yalnızca orada kaydedilir', () => {
    const saved = start().payload()
    expect(open({ ...saved, blocks: [...saved.blocks, { type: 'static', block: 'alert', props: {} }] }).foreign).toBe(true)
    expect(open({ ...saved, blocks: [{ type: 'stat-card', source: 'birlesik-sorgu' }] }).foreign).toBe(true)
  })

  it('çıkarılan tablo, ona bağlı tabloyu ve seçilmiş alanlarını da götürür', () => {
    const e = open()
    e.start('contacts.partner')
    e.add('order')
    e.add('finance.invoice')
    e.pickLink(e.tables[2], 'order.id|source.id')
    e.groups = ['order.date']
    e.remove(1)
    expect(e.tables).toHaveLength(1)
    expect(e.columns).toEqual(['name'])
    expect(e.groups).toEqual(['name'])
  })

  it('aynı tablo ikinci kez başka adla bağlanır; önerisi olmayan elle eşleştirilir', () => {
    const e = start()
    e.add('contacts.partner')
    expect(e.tables.map((t: any) => t.as)).toEqual(['', 'partner', 'partner-2'])
    e.add('note')
    expect(e.tables[3]).toMatchObject({ custom: true, from: '', to: '' })
    expect(e.missing).toContain('Notlar')
    expect(e.drawing).toBe('')
  })
})
