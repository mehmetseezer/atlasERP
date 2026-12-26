import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pageSources, readPageInput, resolvePageInput, type JoinInput } from '../src/index.ts'

const at = { root: resolve(import.meta.dirname, '../../..'), module: 'sales' }
const sources = pageSources(at)
const LINKS: JoinInput['links'] = [{ as: 'partner', source: 'contacts.partner', from: 'customerId', to: 'id' }]
const query = (join: Partial<JoinInput> = {}, block: object = { type: 'data-table', columns: ['number', 'partner.name'] }) =>
  readPageInput(
    JSON.stringify({
      version: 1,
      id: 'siparisler',
      title: 'Siparişler',
      joins: [{ id: 'sorgu', label: 'Siparişler', from: 'sales-order', links: LINKS, ...join }],
      blocks: [{ source: 'sorgu', ...block }],
    })
  )
const page = (...args: Parameters<typeof query>) => resolvePageInput({ ...at, page: query(...args), sources })

describe('sayfanın birleşik kaynağı', () => {
  it('tabloları okur, alanları kayıt adıyla ayırır', () => {
    const found = page()
    expect(found.sources.map((s) => s.id).sort()).toEqual(['contacts.partner', 'sales-order'])
    expect(found.page.joins).toEqual({ sorgu: { from: 'sales-order', links: LINKS } })
    expect(found.page.sources.sorgu).toMatchObject({ fields: [{ name: 'number', label: 'Numara' }, { name: 'partner.name', label: 'Cari: Ad' }] })
  })

  it('kullanılmayan sorgunun tabloları okunmaz', () => {
    const found = page({}, { type: 'data-table', source: 'quotation', columns: ['number'] })
    expect(found.sources.map((s) => s.id)).toEqual(['quotation'])
    expect(found.page.joins).toBeUndefined()
  })

  it('yanlış bağlantı nedeniyle reddedilir', () => {
    const link = (given: object) => page({ links: [{ ...LINKS[0]!, ...given }] })
    expect(() => link({ source: 'finance.yok' })).toThrow('okunamaz')
    expect(() => link({ from: 'documentDate' })).toThrow('bağlantı alanı olamaz')
    expect(() => link({ to: 'yok' })).toThrow('bağlantı alanı olamaz')
    expect(() => link({ as: 'totals' })).toThrow('zaten var')
    expect(() => page({ links: [LINKS[0]!, LINKS[0]!] })).toThrow('zaten var')
    expect(() => page({ id: 'quotation' })).toThrow('başka bir kaynak')
    expect(() => page({ links: Array.from({ length: 7 }, (_, i) => ({ ...LINKS[0]!, as: `p${i}` })) })).toThrow('en çok 6')
  })

  it('özet tablo grup ve hesap ister', () => {
    const summary = (given: object) => page({}, { type: 'summary', groups: ['partner.cityCode'], values: [{}], ...given })
    expect(summary({ values: [{ field: 'totals.total', calc: 'avg' }] }).page.blocks).toHaveLength(1)
    expect(() => summary({ groups: [] })).toThrow('grup alanı')
    expect(() => summary({ values: [] })).toThrow('hesap ekleyin')
    expect(() => summary({ values: [{ field: 'number' }] })).toThrow('burada kullanılamaz')
    expect(() => summary({ values: [{ calc: 'avg' }] })).toThrow('önce')
  })
})

describe('elle yazılmış sözleşmenin alanları', () => {
  const field = (source: string, name: string) => sources.find((s) => s.id === source)?.fields.find((f) => f.name === name)
  it('Türkçe adlarıyla ve rolüne uygun bağlantıyla gelir', () => {
    expect(field('sales-order', 'customerId')).toMatchObject({ label: 'Müşteri', kind: 'ref', source: 'contacts.partner' })
    expect(field('sales-order', 'status')?.options).toMatchObject({ draft: 'Taslak', on_hold: 'Beklemede' })
  })
  it('aynı adlı kayıtta kendi modülündeki önce gelir', () => {
    expect(field('product.product', 'categoryId')).toMatchObject({ source: 'product.category' })
  })
})
