/**
 * x-data="homeEditor(limits)" — ana sayfa düzenleme ekranı (ADR-0035, pages/home_edit.edge).
 * Düzenin tek kaynağı ızgaradaki kutulardır: sıra DOM sırasıdır, ayarlar data-* değerleridir. Eklenen ya da satır sayısı
 * değişen kutunun HTML'i sunucudan gelir (/home/widget).
 */
import { __ } from '../lib/i18n.js'

/** Izgaradaki kutuları kaydedilecek düzene çevirir. */
export function layoutOf(cells) {
  return {
    items: [...cells].map(({ dataset }) => ({
      id: dataset.widget,
      size: dataset.size,
      ...(dataset.kind === 'list' ? { rows: Number(dataset.rows) } : {}),
      ...(dataset.kind === 'links' ? { links: JSON.parse(dataset.links || '[]') } : {}),
    })),
  }
}

const fold = (text) => String(text || '').toLocaleLowerCase('tr-TR')

export function registerHomeEditor(Alpine) {
  Alpine.data('homeEditor', (limits) => ({
    limits,
    ids: [],
    search: '',
    message: '',
    busy: false,
    linking: false,
    links: [],

    init() {
      this.sync()
      this.sortable = window.Sortable?.create(this.$refs.grid, { handle: '.ax-dash__grip', draggable: '.ax-dash__cell', animation: 160, ghostClass: 'is-ghost', onEnd: () => this.sync() })
    },
    destroy() {
      this.sortable?.destroy()
    },

    cells() {
      return this.$refs.grid.querySelectorAll(':scope > .ax-dash__cell')
    },
    sync() {
      this.ids = [...this.cells()].map((c) => c.dataset.widget)
    },
    has(id) {
      return this.ids.includes(id)
    },
    matches(el) {
      return fold(el.dataset.text).includes(fold(this.search).trim())
    },
    anyMatch(section) {
      const term = fold(this.search).trim()
      return [...section.querySelectorAll('[data-text]')].some((el) => fold(el.dataset.text).includes(term))
    },
    fill(event) {
      event.target.elements.layout.value = JSON.stringify(layoutOf(this.cells()))
    },

    async click(event) {
      const add = event.target.closest('[data-add]')
      if (add) return this.add(add.dataset.add)
      const button = event.target.closest('button[data-act]')
      if (!button) return
      const act = button.dataset.act
      if (act === 'links-done') return this.applyLinks()
      if (act === 'links-cancel') return this.closeLinks()
      const cell = button.closest('.ax-dash__cell')
      if (!cell) return
      if (act === 'links') return this.openLinks(cell)
      const name = cell.querySelector('.ax-dash__name').textContent
      if (act === 'remove') {
        if (this.linkCell === cell) this.closeLinks()
        const next = cell.nextElementSibling || cell.previousElementSibling
        cell.remove()
        this.message = __('{name} kaldırıldı.', { name })
        next?.querySelector('[data-act="remove"]')?.focus()
      } else {
        if (act === 'back') cell.previousElementSibling?.before(cell)
        else cell.nextElementSibling?.after(cell)
        button.focus()
        this.message = __('{name} {cell}. sıraya taşındı.', { name, cell: [...this.cells()].indexOf(cell) + 1 })
      }
      this.sync()
    },
    async change(event) {
      const select = event.target.closest('select[data-act]')
      const cell = select?.closest('.ax-dash__cell')
      if (!cell) return
      if (select.dataset.act === 'size') {
        cell.classList.replace(`ax-dash__cell--${cell.dataset.size}`, `ax-dash__cell--${select.value}`)
        cell.dataset.size = select.value
      } else {
        const fresh = await this.load({ ...cell.dataset, rows: select.value })
        if (fresh) {
          cell.replaceWith(fresh)
          fresh.querySelector('[data-act="rows"]')?.focus()
        } else select.value = cell.dataset.rows
      }
    },

    async add(id) {
      if (this.has(id) || this.busy) return
      if (this.ids.length >= this.limits.widgets) return window.Atlas?.toast?.error(__('Ana sayfaya en çok {widgets} bileşen eklenebilir.', { widgets: this.limits.widgets }), __('Bileşen eklenemedi'))
      const cell = await this.load({ widget: id })
      if (!cell) return
      this.$refs.grid.append(cell)
      this.sync()
      this.message = `${cell.querySelector('.ax-dash__name').textContent} eklendi.`
      cell.scrollIntoView({ block: 'nearest' })
      if (cell.dataset.kind === 'links') this.openLinks(cell)
    },
    async load({ widget, size, rows, links }) {
      this.busy = true
      try {
        const query = new URLSearchParams({ id: widget })
        if (size) query.set('size', size)
        if (rows) query.set('rows', rows)
        for (const link of JSON.parse(links || '[]')) query.append('links[]', link)
        const res = await fetch(`/home/widget?${query}`, { headers: { Accept: 'text/html' } })
        if (!res.ok) throw new Error(__('Bileşen yüklenemedi. Sayfayı yenileyip yeniden deneyin.'))
        const template = document.createElement('template')
        template.innerHTML = await res.text()
        return template.content.querySelector('.ax-dash__cell')
      } catch (error) {
        window.Atlas?.toast?.error(error.message, __('Bileşen yüklenemedi'))
        return null
      } finally {
        this.busy = false
      }
    },

    openLinks(cell) {
      this.linkCell = cell
      this.links = JSON.parse(cell.dataset.links || '[]')
      this.search = ''
      this.linking = true
      this.$nextTick(() => this.$refs.linkSearch.focus())
    },
    closeLinks() {
      this.linking = false
      this.search = ''
      this.linkCell = null
    },
    async applyLinks() {
      const cell = this.linkCell
      const fresh = await this.load({ ...cell.dataset, links: JSON.stringify(this.links) })
      if (!fresh) return
      cell.replaceWith(fresh)
      this.closeLinks()
      fresh.querySelector('[data-act="links"]')?.focus()
    },
  }))
}
