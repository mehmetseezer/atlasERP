/**
 * Alpine.data('atlasLookup') — arama destekli seçim (ui::components/select, searchable: true).
 * Panel body'ye taşınır ve tetikleyicinin konumuna göre sabitlenir; ok tuşları, Enter ve Escape çalışır.
 */
import { cssRect, cssViewport } from '../lib/zoom.js'

export function registerLookup(Alpine) {
  Alpine.data('atlasLookup', (config = {}) => ({
    open: false,
    query: '',
    active: 0,
    panelStyle: '',
    selected: String(config.value ?? ''),
    options: Array.isArray(config.options) ? config.options : [],

    get selectedLabel() {
      const found = this.options.find((o) => o.value === this.selected)
      return found ? found.label : ''
    },

    get filtered() {
      const q = this.query.trim().toLocaleLowerCase('tr-TR')
      const list = q
        ? this.options.filter(
            (o) =>
              o.label.toLocaleLowerCase('tr-TR').includes(q) ||
              (o.sublabel && o.sublabel.toLocaleLowerCase('tr-TR').includes(q))
          )
        : this.options
      return list.slice(0, 50)
    },

    reposition() {
      if (!this.open || !this.$refs.trigger) return
      const box = this.$refs.trigger.closest('.ax-input') || this.$refs.trigger
      const r = cssRect(box)
      const height = 288
      const openUp = cssViewport().height - r.bottom < height && r.top > height
      const top = openUp ? Math.max(8, r.top - height - 4) : r.bottom + 4
      this.panelStyle = `position:fixed;top:${top}px;left:${r.left}px;width:${r.width}px;z-index:90;`
    },

    openPanel() {
      this.open = true
      this.active = Math.max(0, this.filtered.findIndex((o) => o.value === this.selected))
      this.$nextTick(() => {
        this.reposition()
        this.$refs.search?.focus()
      })
    },

    toggle() {
      if (this.open) this.close()
      else this.openPanel()
    },

    close() {
      if (!this.open) return
      this.open = false
      this.query = ''
      this.$refs.trigger?.focus()
    },

    move(step) {
      const n = this.filtered.length
      if (!n) return
      this.active = (this.active + step + n) % n
    },

    pickActive() {
      const opt = this.filtered[this.active]
      if (opt && !opt.disabled) this.choose(opt.value)
    },

    choose(value) {
      this.selected = String(value)
      this.$dispatch('change', { value: this.selected })
      this.close()
    },
  }))
}
