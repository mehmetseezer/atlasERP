import { describe, expect, it } from 'vitest'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { columnKind, compareCells, parseCell } from '../js/lib/cell_value.js'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { composeTitle } from '../js/lib/page_heading.js'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { storeHidden } from '../js/components/grid_options.js'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { withoutNotice } from '../js/modules/notices.js'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { shortcutFor } from '../js/modules/shortcuts.js'

const sorted = (cells: string[], direction = 1) => {
  const kind = columnKind(cells) as string
  return [...cells].sort((a, b) => compareCells(a, b, kind, direction) as number)
}

describe('liste sıralaması', () => {
  it.each([
    ['12.910,80 TRY', 12910.8],
    ['₺1.250', 1250],
    ['1.250.000', 1250000],
    ['-3,5', -3.5],
    ['12.5', 12.5],
    ['%20', 20],
    ['24 adet', 24],
  ])('%s sayıdır', (text, value) => {
    expect(parseCell(text)).toEqual({ kind: 'number', value })
  })

  it('tarih sayı değildir; kod ve boş hücre ayrılır', () => {
    expect(parseCell('24.12.2026 09:30')).toEqual({ kind: 'date', value: 202612240930 })
    expect(parseCell('SS-2026-00001')?.kind).toBe('text')
    expect(parseCell('–')).toBeNull()
  })

  it('para tutarı değerine göre sıralanır', () => {
    expect(sorted(['12.910,80 TRY', '4.897,20 TRY', '20.924,40 TRY'])).toEqual(['4.897,20 TRY', '12.910,80 TRY', '20.924,40 TRY'])
  })

  it('tarih güne göre değil zamana göre sıralanır', () => {
    expect(sorted(['05.11.2026', '24.10.2026', '01.12.2026'])).toEqual(['24.10.2026', '05.11.2026', '01.12.2026'])
  })

  it('boş hücre iki yönde de sondadır', () => {
    expect(sorted(['–', '5', '10'])).toEqual(['5', '10', '–'])
    expect(sorted(['–', '5', '10'], -1)).toEqual(['10', '5', '–'])
    expect(sorted(['', 'Çelik', 'Ankara'], -1)).toEqual(['Çelik', 'Ankara', ''])
  })
})

describe('sütun seçimi', () => {
  it('liste başına saklanır; gizli sütun kalmayınca silinir', () => {
    const entries = storeHidden([['/a', ['Tarih']]], '/b', ['Durum'])
    expect(entries).toEqual([['/b', ['Durum']], ['/a', ['Tarih']]])
    expect(storeHidden(entries, '/a', [])).toEqual([['/b', ['Durum']]])
  })
})

describe('kayıt bildirimi', () => {
  it('yalnızca bildirim parametresini siler', () => {
    expect(withoutNotice('http://x/sales/orders?status=draft&saved=1#lines')).toBe('/sales/orders?status=draft#lines')
    expect(withoutNotice('http://x/sales/orders?status=draft')).toBeNull()
  })
})

describe('sekme adı', () => {
  it('kaydın adı menü adından önce gelir ve yinelenmez', () => {
    const title = composeTitle('SS-1 · Delta', 'Siparişler · Atlas ERP')
    expect(title).toBe('SS-1 · Delta · Siparişler · Atlas ERP')
    expect(composeTitle('SS-1 · Delta', title)).toBe(title)
  })
})

describe('klavye kısayolları', () => {
  const key = (over: object) => ({ key: '', code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...over })
  it('Ctrl+S yazarken de kaydeder, diğerleri yazarken çalışmaz', () => {
    expect(shortcutFor(key({ key: 's', ctrlKey: true }), true)).toBe('save')
    expect(shortcutFor(key({ key: '/' }), true)).toBeNull()
    expect(shortcutFor(key({ key: '/' }), false)).toBe('search')
    expect(shortcutFor(key({ key: '?', shiftKey: true }), false)).toBe('help')
    expect(shortcutFor(key({ key: '˜', code: 'KeyN', altKey: true }), false)).toBe('new')
  })
})
