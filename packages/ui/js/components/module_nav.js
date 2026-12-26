/**
 * Alpine.data('atlasModuleNav') — kenar menüdeki modül listesi ve menü paneli (D365 gezinti bölmesi).
 *
 * Fare bir modülün üzerinde durunca modülün bütün menüsü kenar menünün sağında açılır; klavyede sağ ok açar,
 * sol ok ya da Esc kapatır. Dokunmatikte panel açılmaz, bağlantı modülün ilk sayfasına gider.
 * Menü verisi yerleşimdeki #atlas-menus adasından okunur; ayrı istek yapılmaz.
 */
import { readScopedJson, writeScopedJson } from '../lib/storage_scope.js'
import { cssViewport } from '../lib/zoom.js'

const OPEN_DELAY = 120
const SWITCH_DELAY = 60
/** Fare panele doğru çapraz giderken aradaki modüller paneli değiştirmesin. */
const AIM_DELAY = 280
const CLOSE_DELAY = 300
const ROWS_PER_COLUMN = 18
const MAX_COLUMNS = 4
const CLOSED_KEY = 'atlas_menu_closed'
const SECTION_KEY = 'atlas_nav_modules'

/**
 * Düz menü listesini (önce üst öğe, sonra alt öğeleri; `depth` ile) modül ağacına çevirir.
 * Grubu olmayan sayfalar adsız ilk grupta toplanır; daha derin sayfalar kendi grubuna katılır.
 */
export function moduleTree(items) {
  const modules = new Map()
  let mod = null
  let group = null
  ;(items || []).forEach((item, i) => {
    if (item.depth === 0) {
      mod = { id: item.id, name: item.name, route: item.route, groups: [] }
      group = null
      modules.set(item.id, mod)
      return
    }
    if (!mod) return
    const page = { id: item.id, name: item.name, route: item.route, icon: item.icon }
    if (item.depth === 1) {
      if (items[i + 1]?.depth > 1) {
        group = { id: item.id, name: item.name, items: [] }
        mod.groups.push(group)
        return
      }
      group = null
      let loose = mod.groups.find((g) => !g.name)
      if (!loose) mod.groups.unshift((loose = { id: `${mod.id}:`, name: '', items: [] }))
      loose.items.push(page)
      return
    }
    group?.items.push(page)
  })
  return modules
}

export function columnCount(groups, available = MAX_COLUMNS) {
  const rows = groups.reduce((n, g) => n + g.items.length + (g.name ? 1 : 0), 0)
  return Math.max(1, Math.min(MAX_COLUMNS, available, groups.length, Math.ceil(rows / ROWS_PER_COLUMN)))
}

export function registerModuleNav(Alpine) {
  Alpine.data('atlasModuleNav', () => {
    let tree = null
    let timer = 0
    let lastX = 0
    let opener = null
    return {
      modOpen: false,
      modFrom: 'bottom',
      listOpen: true,
      /** Menüsü açık modül ({ id, name, route, groups }) ya da null. */
      pane: null,
      paneStyle: '',
      closed: readScopedJson(CLOSED_KEY, []),

      init() {
        try {
          this.listOpen = localStorage.getItem(SECTION_KEY) !== 'closed'
        } catch {
          /* depolama kapalı: liste açık kalır */
        }
      },

      destroy() {
        clearTimeout(timer)
      },

      toggleList() {
        this.listOpen = !this.listOpen
        try {
          localStorage.setItem(SECTION_KEY, this.listOpen ? 'open' : 'closed')
        } catch {
          /* depolama kapalı */
        }
      },

      hover(event) {
        if (event.pointerType !== 'mouse') return
        const aiming = event.clientX > lastX + 2
        lastX = event.clientX
        if (event.target.closest('.ax-modpane')) return clearTimeout(timer)
        const el = event.target.closest('[data-module-id]')
        if (!el) return this.later(() => this.hidePane(), CLOSE_DELAY)
        if (this.pane?.id === el.dataset.moduleId) return clearTimeout(timer)
        this.later(() => this.showPane(el), !this.pane ? OPEN_DELAY : aiming ? AIM_DELAY : SWITCH_DELAY)
      },

      leave() {
        this.later(() => this.hidePane(), CLOSE_DELAY)
      },

      later(run, delay) {
        clearTimeout(timer)
        timer = setTimeout(run, delay)
      },

      showPane(el) {
        clearTimeout(timer)
        if (!el.isConnected || window.matchMedia('(max-width: 1023px)').matches) return false
        if (!tree) {
          try {
            tree = moduleTree(JSON.parse(document.getElementById('atlas-menus').textContent))
          } catch {
            tree = new Map()
          }
        }
        const mod = tree.get(el.dataset.moduleId)
        if (!mod || !mod.groups.length) {
          this.hidePane()
          return false
        }
        // Modül seçici listesi daraltılmış menüden geniştir; panel onun da sağından başlar.
        const side = this.$root
        const list = el.closest('.ax-modfly')
        const left = Math.max(side.offsetWidth, list ? list.offsetLeft + list.offsetWidth : 0)
        const room = Math.floor((cssViewport().width - left - 40) / 240)
        this.paneStyle = `left:${left}px;--_cols:${columnCount(mod.groups, Math.max(1, room))}`
        this.pane = mod
        opener = el
        return true
      },

      hidePane(refocus = false) {
        clearTimeout(timer)
        if (!this.pane) return
        this.pane = null
        if (refocus) opener?.focus()
      },

      /** Klavye: sağ ok menüyü açıp ilk sayfaya geçer. */
      enterPane(event) {
        const el = event.target.closest('.ax-side__scroll [data-module-id]')
        if (!el || !this.showPane(el)) return
        event.preventDefault()
        this.$nextTick(() => this.$refs.pane.querySelector('a, button')?.focus())
      },

      escape() {
        if (this.pane) this.hidePane(this.$refs.pane.contains(document.activeElement))
        else this.modOpen = false
      },

      isClosed(id) {
        return this.closed.includes(id)
      },

      toggleGroup(id) {
        this.saveClosed(this.isClosed(id) ? this.closed.filter((x) => x !== id) : [...this.closed, id])
      },

      toggleAll(open) {
        const ids = this.pane.groups.filter((g) => g.name).map((g) => g.id)
        const rest = this.closed.filter((x) => !ids.includes(x))
        this.saveClosed(open ? rest : [...rest, ...ids])
      },

      saveClosed(ids) {
        this.closed = ids
        writeScopedJson(CLOSED_KEY, ids)
      },
    }
  })
}
