import { describe, expect, it } from 'vitest'
import { widgetMoney } from '@atlas/sdk'
import { MAX_WIDGETS, defaultLayout, greeting, parseLayout, readLayout, type HomeWidget } from '../http/home_layout.ts'

const catalog: HomeWidget[] = [
  { id: 'platform.links', kind: 'links' },
  { id: 'platform.modules', kind: 'modules', size: 'large', suggest: 1 },
  { id: 'sales.month', kind: 'stat', suggest: 20 },
  { id: 'finance.due', kind: 'stat', suggest: 10 },
  { id: 'sales.trend', kind: 'chart', suggest: 5 },
  { id: 'sales.quotes', kind: 'list' },
]

describe('ana sayfa düzeni', () => {
  it('varsayılan düzende önce sayılar, sonra grafikler, en sonda modüller vardır; önerilmeyen bileşen yoktur', () => {
    expect(defaultLayout(catalog)).toEqual([
      { id: 'finance.due', size: 'small' },
      { id: 'sales.month', size: 'small' },
      { id: 'sales.trend', size: 'large' },
      { id: 'platform.modules', size: 'large' },
    ])
  })

  it('varsayılan düzende yarım kutular çiftse genişlikleri değişmez', () => {
    const sizes = defaultLayout([...catalog, { id: 'crm.mine', kind: 'list', suggest: 6 }]).map((i) => i.size)
    expect(sizes).toEqual(['small', 'small', 'medium', 'medium', 'large'])
  })

  it('görülemeyen ve yinelenen bileşeni atlar, geçersiz ayarı varsayılana çevirir', () => {
    const items = [{ id: 'hr.gone', size: 'small' }, { id: 'sales.quotes', size: 'small', rows: 10 }, { id: 'sales.quotes' }, { id: 'finance.due', size: 'large', rows: 5 }]
    expect(readLayout({ items }, catalog)).toEqual([
      { id: 'sales.quotes', size: 'medium', rows: 10 },
      { id: 'finance.due', size: 'small' },
    ])
    expect(readLayout({}, catalog)).toBeUndefined()
    expect(readLayout({ items: [] }, catalog)).toEqual([])
  })

  it('kısayolda yalnızca uygulama içi adres kalır', () => {
    const text = JSON.stringify({ items: [{ id: 'platform.links', size: 'small', links: ['/sales/orders', '//evil.test', 'https://evil.test', '/\\evil.test', '/sales/orders', 5] }] })
    expect(parseLayout(text, catalog)).toEqual([{ id: 'platform.links', size: 'small', links: ['/sales/orders'] }])
  })

  it('bozuk ve çok büyük düzeni reddeder', () => {
    for (const text of ['', '{', 'null', '{"items":{}}', '{"items":[null]}', '{"items":[{"id":"<b>"}]}']) expect(() => parseLayout(text, catalog)).toThrow(/okunamadı/)
    const items = Array.from({ length: MAX_WIDGETS + 1 }, (_, i) => ({ id: `sales.w${i}` }))
    expect(() => parseLayout(JSON.stringify({ items }), catalog)).toThrow(/en çok/)
  })

  it('tutarı ve selamlamayı yazar', () => {
    expect(['0', '1234567.5', '-1200.00', '999', '—'].map(widgetMoney)).toEqual(['0,00', '1.234.567,50', '-1.200,00', '999,00', '—'])
    expect(greeting(new Date('2026-12-25T21:30:00Z'))).toEqual({ text: 'İyi geceler', date: '26 Aralık 2026 Cumartesi' })
    expect(greeting(new Date('2026-12-26T06:00:00Z')).text).toBe('Günaydın')
  })
})
