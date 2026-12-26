import { describe, expect, it } from 'vitest'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { columnCount, moduleTree } from '../js/components/module_nav.js'

const entry = (id: string, depth: number) => ({ id, depth, name: id.toUpperCase(), route: `/${id}`, icon: 'ti ti-list' })
const group = (rows: number, name = 'G') => ({ name, items: Array.from({ length: rows }, () => ({})) })

describe('moduleTree', () => {
  it('düz listeyi modül, grup ve sayfalara ayırır', () => {
    const tree = moduleTree([entry('sales', 0), entry('orders', 1), entry('list', 2), entry('deep', 3), entry('hr', 0), entry('people', 1)])
    expect([...tree.keys()]).toEqual(['sales', 'hr'])
    expect(tree.get('sales').groups.map((g: any) => [g.name, g.items.map((i: any) => i.id)])).toEqual([['ORDERS', ['list', 'deep']]])
    expect(tree.get('hr').groups).toMatchObject([{ name: '', items: [{ id: 'people', route: '/people' }] }])
  })

  it('grupsuz sayfalar adsız ilk grupta toplanır; alt menüsü olmayan modülün grubu yoktur', () => {
    const tree = moduleTree([entry('m', 0), entry('g', 1), entry('a', 2), entry('b', 1), entry('c', 1), entry('empty', 0)])
    expect(tree.get('m').groups.map((g: any) => [g.name, g.items.length])).toEqual([['', 2], ['G', 1]])
    expect(tree.get('empty').groups).toEqual([])
  })
})

describe('columnCount', () => {
  it('sütun sayısı satıra göre artar, grup sayısını ve ekrana sığanı aşmaz', () => {
    expect(columnCount([group(5)])).toBe(1)
    expect(columnCount([group(40)])).toBe(1)
    expect(columnCount([group(12), group(12), group(12)])).toBe(3)
    expect(columnCount(Array.from({ length: 9 }, () => group(12)))).toBe(4)
    expect(columnCount(Array.from({ length: 9 }, () => group(12)), 2)).toBe(2)
  })
})
