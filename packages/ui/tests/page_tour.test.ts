import { describe, expect, it } from 'vitest'
import { TOUR_PARTS } from '@atlas/sdk'
// @ts-expect-error -- tarayıcı modülü, tip dosyası yok
import { AUTO_LIMIT, PARTS, placeCard, tourSteps } from '../js/lib/tour_steps.js'
// @ts-expect-error -- tarayıcı modülü, tip dosyası yok
import { editorPages, writeTours } from '../js/components/tour_editor.js'

interface Step {
  target: string
  title: string
  item: string
}
const page = {
  page: 'sales.orders.index',
  title: 'Satış siparişleri',
  text: 'Müşteri siparişleri.',
  introduce: true,
  steps: [{ target: 'new', title: 'Sipariş açın', text: 'Buradan.' }],
  module: { id: 'sales', name: 'Satış', text: 'Satış modülü.' },
  root: false,
  seen: [] as string[],
}
const on = (...targets: string[]) => (target: string) => (targets.includes(target) ? {} : null)
const steps = (data: object, options: object) => tourSteps({ ...page, ...data }, options) as Step[]

describe('tur adımları', () => {
  it('ortak parçalar sdk ile aynıdır', () => {
    expect(Object.keys(PARTS).sort()).toEqual(Object.keys(TOUR_PARTS).sort())
  })

  it('ilk açılış: modül, sayfa, modülün adımı, sonra ekrandaki ortak parçalar', () => {
    const found = steps({}, { manual: false, find: on('new', 'filter', 'menu') })
    expect(found.map((s) => [s.title, s.item])).toEqual([
      ['Satış', 'module:sales'],
      ['Satış siparişleri', 'page:sales.orders.index'],
      ['Sipariş açın', 'page:sales.orders.index'],
      ['Hızlı süzgeç', 'part:filter'],
      ['Menü', 'part:menu'],
    ])
  })

  it('görülen parça başka sayfada yeniden anlatılmaz; hepsi görüldüyse tur başlamaz', () => {
    const find = on('filter', 'views')
    expect(steps({ steps: [], seen: ['module:sales', 'part:filter'] }, { manual: false, find }).map((s) => s.item)).toEqual(['page:sales.orders.index', 'part:views'])
    expect(steps({ seen: ['module:sales', 'page:sales.orders.index', 'part:filter', 'part:views'] }, { manual: false, find })).toEqual([])
  })

  it('düğmeyle açılınca sayfanın hepsi anlatılır; uygulama çerçevesi yalnızca ana sayfada', () => {
    const find = on('filter', 'menu')
    const seen = ['module:sales', 'page:sales.orders.index', 'part:filter', 'part:menu']
    expect(steps({ steps: [], seen }, { manual: true, find }).map((s) => s.item)).toEqual(['page:sales.orders.index', 'part:filter'])
    expect(steps({ steps: [], seen, root: true }, { manual: true, find })[0]!.item).toBe('module:sales')
    expect(steps({ page: 'home', module: null, steps: [], seen }, { manual: true, find }).map((s) => s.item)).toEqual(['page:home', 'part:filter', 'part:menu'])
  })

  it('metni olmayan form sayfasında yalnızca yeni parçalar; kendiliğinden tur kısa kalır', () => {
    expect(steps({ introduce: false, module: null, steps: [] }, { manual: false, find: on('save') }).map((s) => s.item)).toEqual(['part:save'])
    expect(steps({}, { manual: false, find: () => ({}) })).toHaveLength(AUTO_LIMIT)
  })
})

describe('kartın yeri', () => {
  const card = { width: 360, height: 180 }
  const view = { width: 1200, height: 800 }
  const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height })

  it('altına, sığmazsa üstüne, yanına ve ortaya yerleşir; ekrandan taşmaz', () => {
    expect(placeCard(rect(20, 100, 80, 32), card, view)).toEqual({ side: 'below', left: 12, top: 146 })
    expect(placeCard(rect(600, 740, 80, 32), card, view)).toMatchObject({ side: 'above', top: 546 })
    expect(placeCard(rect(0, 48, 240, 752), card, view)).toMatchObject({ side: 'right', left: 254 })
    expect(placeCard(rect(900, 48, 300, 752), card, view)).toMatchObject({ side: 'left', left: 526 })
    expect(placeCard(null, card, view)).toEqual({ side: 'center', left: 420, top: 310 })
  })
})

describe('tur düzenleyicisi', () => {
  it('tanım okunup yazılınca aynı kalır; boş sayfa yazılmaz', () => {
    const tours = {
      module: 'Servis işleri.',
      pages: {
        'tickets.index': { text: 'Talepler.', steps: [{ target: 'text:Onayla', title: 'Onay', text: 'Onaylar.' }, { target: 'field:subject', title: 'Konu', text: 'Kısa yazın.' }] },
        'eski.index': { auto: false },
      },
    }
    const pages = editorPages([{ name: 'tickets.index', label: 'Talepler', href: '/servis/tickets' }, { name: 'tickets.new', label: 'Yeni', href: null }], tours)
    expect(pages.map((p: { name: string }) => p.name)).toEqual(['tickets.index', 'tickets.new', 'eski.index'])
    expect(writeTours(tours.module, pages)).toEqual(tours)
  })
})
