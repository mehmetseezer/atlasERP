/**
 * Alpine.data('axGridOptions') — liste sayfasında "Sütunlar" menüsü (ui::components/page_header).
 *
 * Sayfanın ana tablosunda sütun gizler, satır yoğunluğunu değiştirir ve satıra tıklayınca kaydı açar.
 * Sütun seçimi listeye, yoğunluk kullanıcıya göre bu tarayıcıda saklanır. İlk sütun kaydı
 * tanıtır ve açar; gizlenemez.
 */
import { readScopedJson, writeScopedJson } from '../lib/storage_scope.js'

const COLUMNS_KEY = 'atlas_grid_columns'
const DENSITY_KEY = 'atlas_grid_density'
const INTERACTIVE = 'a, button, input, select, textarea, label, summary, [contenteditable]'

/** Saklanan seçim [[liste yolu, [gizli sütun adları]], …] biçimindedir; en son kullanılan 60 liste tutulur. */
export function storeHidden(entries, path, hidden) {
  const rest = entries.filter(([key]) => key !== path)
  return (hidden.length ? [[path, hidden], ...rest] : rest).slice(0, 60)
}

/** Satırın açacağı kayıt: ilk iki hücredeki ilk bağlantı. */
export function rowLink(row) {
  for (const cell of Array.from(row.cells).slice(0, 2)) {
    const link = cell.querySelector('a[href]:not(.ax-btn)')
    if (link) return link
  }
  return null
}

export function registerGridOptions(Alpine) {
  Alpine.data('axGridOptions', () => ({
    open: false,
    columns: [],
    comfortable: readScopedJson(DENSITY_KEY, [])[0] === 'comfortable',
    _table: null,

    init() {
      // Tablo başlığın altında çizilir; sütun menüleri kurulduktan sonra okunur.
      this.$nextTick(() => setTimeout(() => this.connect()))
    },

    connect() {
      const table = document.querySelector('#main-content .ax-grid__table')
      if (!table?.tHead || !table.querySelector('tbody td:not([colspan])')) return
      this._table = table
      const heads = Array.from(table.tHead.rows[0]?.cells ?? [])
      if (heads.some((th) => th.colSpan > 1)) return
      const hidden = readScopedJson(COLUMNS_KEY, []).find(([path]) => path === window.location.pathname)?.[1] ?? []
      const first = heads.findIndex((th) => th.textContent.trim() && !th.querySelector('input'))
      this.columns = heads
        .map((th, index) => ({ index, label: th.textContent.replace(/\s+/g, ' ').trim(), locked: index === first }))
        .filter((column) => column.label)
        .map((column) => ({ ...column, visible: column.locked || !hidden.includes(column.label) }))
      this.paint()
      this.linkRows()
    },

    /** Canlı yenileme satırları değiştirdi. */
    afterRefresh() {
      if (!this._table?.isConnected) return this.connect()
      this.paint()
      this.markRows()
    },

    paint() {
      if (!this._table) return
      const hidden = new Set(this.columns.filter((c) => !c.visible).map((c) => c.index))
      for (const row of this._table.rows) {
        if (row.querySelector('[colspan]')) continue
        Array.from(row.cells).forEach((cell, index) => (cell.hidden = hidden.has(index)))
      }
      this._table.closest('.ax-grid')?.classList.toggle('ax-grid--comfortable', this.comfortable)
    },

    markRows() {
      if (this._table.closest('[x-data^="axListFact"]')) return false
      for (const row of this._table.tBodies[0].rows) if (rowLink(row)) row.dataset.rowLink = ''
      return true
    },

    linkRows() {
      if (!this.markRows()) return
      this._table.tBodies[0].addEventListener('click', (event) => {
        const row = event.target.closest('tr[data-row-link]')
        if (!row || event.target.closest(INTERACTIVE) || String(window.getSelection())) return
        const link = rowLink(row)
        if (event.ctrlKey || event.metaKey) window.open(link.href, '_blank', 'noopener')
        else link.click()
      })
    },

    get hiddenCount() {
      return this.columns.filter((c) => !c.visible).length
    },

    toggle(column) {
      if (column.locked) return
      column.visible = !column.visible
      this.save()
    },

    reset() {
      for (const column of this.columns) column.visible = true
      this.save()
    },

    save() {
      const hidden = this.columns.filter((c) => !c.visible).map((c) => c.label)
      writeScopedJson(COLUMNS_KEY, storeHidden(readScopedJson(COLUMNS_KEY, []), window.location.pathname, hidden))
      this.paint()
    },

    setDensity(comfortable) {
      this.comfortable = comfortable
      writeScopedJson(DENSITY_KEY, [comfortable ? 'comfortable' : 'compact'])
      this.paint()
    },
  }))
}
