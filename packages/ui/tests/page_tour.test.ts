import { describe, expect, it } from 'vitest'
import { TOUR_PARTS } from '@atlas/sdk'
// @ts-expect-error -- tarayıcı modülü, tip dosyası yok
import { PARTS, placeCard, tourSteps } from '../js/lib/tour_steps.js'
// @ts-expect-error -- tarayıcı modülü, tip dosyası yok
import { editorPages, writeTours } from '../js/components/tour_editor.js'

interface Step {
  target: string
  title: string
}
const page = {
  page: 'sales.orders.index',
  title: 'Satış siparişleri',
  text: 'Müşteri siparişleri.',
  steps: [{ target: 'new', title: 'Sipariş açın', text: 'Buradan.' }],
  module: null,
}
const on = (...targets: string[]) => (target: string) => (targets.includes(target) ? {} : null)
const titles = (data: object, ...targets: string[]) => (tourSteps({ ...page, ...data }, { find: on(...targets) }) as Step[]).map((s) => s.title)

describe('tur adımları', () => {
  it('ortak parçalar sdk ile aynıdır', () => {
    expect(Object.keys(PARTS).sort()).toEqual(Object.keys(TOUR_PARTS).sort())
  })

  it('sayfa, modülün adımı, sonra ekrandaki ortak parçalar; ekranda olmayan anlatılmaz', () => {
    expect(titles({}, 'new', 'filter')).toEqual(['Satış siparişleri', 'Sipariş açın', 'Hızlı süzgeç'])
    expect(titles({}, 'filter')).toEqual(['Satış siparişleri', 'Hızlı süzgeç'])
    expect(titles({ title: '', steps: [] })).toEqual(['Bu sayfa'])
  })

  it('modül tanıtımı verildiyse ilk adımdır; uygulama çerçevesi yalnızca ana sayfada anlatılır', () => {
    expect(titles({ module: { name: 'Satış', text: 'Satış modülü.' }, steps: [] }, 'menu')).toEqual(['Satış', 'Satış siparişleri'])
    expect(titles({ page: 'home', title: 'Ana sayfa', steps: [] }, 'filter', 'menu')).toEqual(['Ana sayfa', 'Hızlı süzgeç', 'Menü'])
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
        'eski.index': { text: 'Eski sayfa.' },
      },
    }
    const pages = editorPages([{ name: 'tickets.index', label: 'Talepler', href: '/servis/tickets' }, { name: 'tickets.new', label: 'Yeni', href: null }], tours)
    expect(pages.map((p: { name: string }) => p.name)).toEqual(['tickets.index', 'tickets.new', 'eski.index'])
    expect(writeTours(tours.module, pages)).toEqual(tours)
  })
})
