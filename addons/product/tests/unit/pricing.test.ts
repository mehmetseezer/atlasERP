import { describe, expect, it } from 'vitest'
import { findPrice, lineAmounts, type PriceContext } from '../../application/pricing.ts'
import type { PricelistItemRow, PricelistRow } from '../../application/rows.ts'
import { changedPrice, normalizePercent } from '../../domain/price-formula.ts'
import { formatRatio, parseDecimal, ratio } from '../../domain/product.ts'

const list = (id: string, over: Partial<PricelistRow> = {}): PricelistRow => ({
  id,
  company_id: 'c',
  code: id.toUpperCase(),
  name: id,
  currency_code: 'TRY',
  type: 'sale',
  valid_from: '',
  valid_to: '',
  includes_tax: 0,
  priority: 10,
  is_default: 0,
  is_active: 1,
  version: 1,
  created_at: '',
  updated_at: '',
  ...over,
})
let seq = 0
const item = (over: Partial<PricelistItemRow>): PricelistItemRow => ({
  id: `i${++seq}`,
  company_id: 'c',
  pricelist_id: 'l',
  applies_to: 'template',
  target_id: 't',
  min_qty: '0',
  uom_code: null,
  price: '100',
  basis: 'fixed',
  base_pricelist_id: null,
  percent: '0',
  round_to: '',
  valid_from: '',
  valid_to: '',
  created_at: '',
  updated_at: '',
  ...over,
})
const ctx = (qty: string, over: Partial<PriceContext> = {}): PriceContext => ({
  variantId: 'v',
  templateId: 't',
  categoryIds: ['alt', 'ust'],
  date: '2026-06-01',
  qty: parseDecimal(qty)!,
  uom: 'C62',
  saleUom: 'C62',
  ratios: new Map([
    ['C62', ratio(1n, 1n)],
    ['CT', ratio(24n, 1n)],
  ]),
  ...over,
})
const price = (r: ReturnType<typeof findPrice>) => (r ? formatRatio(r.price, 2) : undefined)

describe('fiyat bulma (iş kuralı 6)', () => {
  const lists = [list('l')]

  it('aynı seviyede en yüksek uygun kademe seçilir', () => {
    const items = [item({ price: '100' }), item({ price: '90', min_qty: '10' })]
    expect(price(findPrice(lists, items, ctx('9')))).toBe('100.00')
    expect(price(findPrice(lists, items, ctx('15')))).toBe('90.00')
  })

  it('varyant > ürün > kategori (yakından uzağa) > tümü', () => {
    const items = [
      item({ applies_to: 'all', target_id: null, price: '1' }),
      item({ applies_to: 'category', target_id: 'ust', price: '2' }),
      item({ applies_to: 'category', target_id: 'alt', price: '3' }),
      item({ applies_to: 'template', price: '4' }),
      item({ applies_to: 'variant', target_id: 'v', price: '5' }),
    ]
    expect(price(findPrice(lists, items, ctx('1')))).toBe('5.00')
    expect(price(findPrice(lists, items.slice(0, 4), ctx('1')))).toBe('4.00')
    expect(price(findPrice(lists, items.slice(0, 3), ctx('1')))).toBe('3.00')
    expect(price(findPrice(lists, items.slice(0, 2), ctx('1')))).toBe('2.00')
    expect(price(findPrice(lists, items.slice(0, 1), ctx('1')))).toBe('1.00')
  })

  it('tarih aralığı dışındaki satır yok sayılır', () => {
    const items = [item({ price: '100' }), item({ price: '50', valid_from: '2020-01-01', valid_to: '2020-12-31' })]
    expect(price(findPrice(lists, items, ctx('1')))).toBe('100.00')
  })

  it('koli fiyatı istenen birime çevrilir; kademe satırın biriminde karşılaştırılır', () => {
    const items = [item({ price: '240', uom_code: 'CT' })]
    expect(price(findPrice(lists, items, ctx('1')))).toBe('10.00')
    expect(price(findPrice(lists, items, ctx('1', { uom: 'CT' })))).toBe('240.00')
    const tiered = [item({ price: '10' }), item({ price: '8', min_qty: '2', uom_code: 'CT' })]
    expect(price(findPrice(lists, tiered, ctx('47')))).toBe('10.00')
    expect(price(findPrice(lists, tiered, ctx('48')))).toBe('0.33')
  })

  it('listeler sırayla denenir; ilk listede uyan yoksa sonrakine geçilir', () => {
    const two = [list('a'), list('b')]
    const items = [item({ pricelist_id: 'b', price: '7' })]
    expect(findPrice(two, items, ctx('1'))?.list.id).toBe('b')
    expect(findPrice(two, [], ctx('1'))).toBeUndefined()
  })
})

describe('satır tutarı ve KDV (iş kuralı 7)', () => {
  const twenty = ratio(1n, 5n)
  const text = (r: ReturnType<typeof lineAmounts>) => ({
    net: formatRatio(r.net, 2),
    tax: formatRatio(r.tax, 2),
    gross: formatRatio(r.gross, 2),
  })

  it('KDV hariç fiyatta KDV eklenir', () => {
    expect(text(lineAmounts(ratio(15n, 1n), ratio(90n, 1n), twenty, false))).toEqual({
      net: '1350.00',
      tax: '270.00',
      gross: '1620.00',
    })
  })

  it('KDV dahil 120,00 → 100,00 + 20,00; satır bazında yuvarlanır', () => {
    expect(text(lineAmounts(ratio(1n, 1n), ratio(120n, 1n), twenty, true))).toEqual({
      net: '100.00',
      tax: '20.00',
      gross: '120.00',
    })
    expect(text(lineAmounts(ratio(3n, 1n), parseDecimal('9.99')!, twenty, true))).toEqual({
      net: '24.98',
      tax: '4.99',
      gross: '29.97',
    })
  })
})

describe('formüllü fiyat', () => {
  const vat = ratio(20n, 100n)
  const formula = (lists: PricelistRow[], cost?: string) => ({
    formula: { lists: new Map(lists.map((l) => [l.id, l])), cost: cost ? parseDecimal(cost) : undefined, vat },
  })
  const rule = (over: Partial<PricelistItemRow>) => item({ applies_to: 'all', target_id: null, price: '0', ...over })

  it('kaynak listenin fiyatına yüzde uygulanır ve adıma yuvarlanır', () => {
    const lists = [list('l'), list('toptan')]
    const items = [
      rule({ basis: 'list', base_pricelist_id: 'toptan', percent: '-10', round_to: '0.5' }),
      item({ pricelist_id: 'toptan', price: '33.40' }),
      item({ pricelist_id: 'toptan', price: '30', min_qty: '10' }),
    ]
    // 33,40 × 0,90 = 30,06 → 30,00; kademe kaynakta aranır: 30 × 0,90 = 27
    expect(price(findPrice([lists[0]!], items, ctx('1', formula(lists))))).toBe('30.00')
    expect(price(findPrice([lists[0]!], items, ctx('10', formula(lists))))).toBe('27.00')
  })

  it('KDV hariç kaynaktan KDV dahil listeye ve tersine KDV çevrilir', () => {
    const lists = [list('l', { includes_tax: 1 }), list('haric')]
    const items = [rule({ basis: 'list', base_pricelist_id: 'haric' }), item({ pricelist_id: 'haric', price: '100' })]
    expect(price(findPrice([lists[0]!], items, ctx('1', formula(lists))))).toBe('120.00')
    const back = [list('l'), list('haric', { includes_tax: 1 })]
    expect(price(findPrice([back[0]!], items, ctx('1', formula(back))))).toBe('83.33')
  })

  it('maliyet stok birimi başınadır; maliyeti olmayan üründe satır atlanır', () => {
    const lists = [list('l')]
    const items = [rule({ basis: 'cost', percent: '25' }), rule({ applies_to: 'category', target_id: 'ust', price: '9', basis: 'fixed' })]
    expect(price(findPrice(lists, items.slice(0, 1), ctx('1', { uom: 'CT', ...formula(lists, '4') })))).toBe('120.00')
    expect(findPrice(lists, items.slice(0, 1), ctx('1', formula(lists)))).toBeUndefined()
    expect(price(findPrice(lists, items, ctx('1', formula(lists, '4'))))).toBe('9.00')
  })

  it('birbirini gösteren listeler sonsuz döngüye girmez', () => {
    const lists = [list('l'), list('m')]
    const items = [rule({ basis: 'list', base_pricelist_id: 'm' }), rule({ pricelist_id: 'm', basis: 'list', base_pricelist_id: 'l' })]
    expect(findPrice([lists[0]!], items, ctx('1', formula(lists)))).toBeUndefined()
  })
})

describe('toplu fiyat değişikliği', () => {
  it('yüzde ya da tutarla değişir, adımın katına yarım yukarı yuvarlanır', () => {
    expect(changedPrice('19.90', { mode: 'percent', value: '10', roundTo: '' })).toBe('21.8900')
    expect(changedPrice('19.90', { mode: 'percent', value: '10', roundTo: '0.05' })).toBe('21.9000')
    expect(changedPrice('12.25', { mode: 'amount', value: '0.25', roundTo: '1' })).toBe('13.0000')
    expect(changedPrice('3', { mode: 'amount', value: '-4', roundTo: '' })).toBeUndefined()
  })

  it('yüzde −100 ile 1000 arasındadır', () => {
    expect(normalizePercent('-12,50')).toBe('-12.5')
    expect(normalizePercent('100')).toBe('100')
    expect(normalizePercent('-100')).toBeUndefined()
    expect(normalizePercent('1001')).toBeUndefined()
  })
})
