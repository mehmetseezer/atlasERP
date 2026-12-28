/**
 * Alpine.data('atlasLookup') — arama destekli seçim (ui::components/select, searchable: true).
 * Panel body'ye taşınır ve tetikleyicinin konumuna göre sabitlenir; ok tuşları, Enter ve Escape çalışır.
 *
 * `dependsOn` verilirse (ör. ilçe → il) yalnızca aynı formdaki o alanın değerine ait seçenekler (`parent`)
 * listelenir. Üst alan değişince ona ait olmayan seçim silinir.
 */
import { anchorStyle, isScrolledAway } from '../lib/anchor.js'
import { cssRect, cssViewport } from '../lib/zoom.js'

export function registerLookup(Alpine) {
  Alpine.data('atlasLookup', (config = {}) => ({
    open: false,
    query: '',
    active: 0,
    panelStyle: '',
    selected: String(config.value ?? ''),
    options: Array.isArray(config.options) ? config.options : [],
    dependsOn: config.dependsOn || '',
    parent: '',

    init() {
      const form = this.dependsOn && this.$root.closest('form')
      if (!form) return
      // elements.namedItem kullanılmaz: aynı adı `id` olarak taşıyan düğmeyi de bulup liste döndürür.
      const read = () => String(form.querySelector(`[name="${this.dependsOn}"]`)?.value ?? '')
      // Üst alan da bu bileşense değerini Alpine yazar: ilk çizim ve her değişiklik bir adım sonra okunur.
      this.$nextTick(() => (this.parent = read()))
      form.addEventListener('change', () => this.$nextTick(() => this.follow(read())))
    },

    follow(parent) {
      if (parent === this.parent) return
      this.parent = parent
      const chosen = this.options.find((o) => o.value === this.selected)
      if (chosen && chosen.parent !== parent) this.choose('')
    },

    get waiting() {
      return this.dependsOn !== '' && this.parent === ''
    },

    get available() {
      return this.dependsOn ? this.options.filter((o) => o.parent === this.parent) : this.options
    },

    get selectedLabel() {
      const found = this.options.find((o) => o.value === this.selected)
      return found ? found.label : ''
    },

    get filtered() {
      const q = this.query.trim().toLocaleLowerCase('tr-TR')
      const list = q
        ? this.available.filter(
            (o) =>
              o.label.toLocaleLowerCase('tr-TR').includes(q) ||
              (o.sublabel && o.sublabel.toLocaleLowerCase('tr-TR').includes(q))
          )
        : this.available
      return list.slice(0, 50)
    },

    reposition() {
      if (!this.open || !this.$refs.trigger) return
      const box = this.$refs.trigger.closest('.ax-input') || this.$refs.trigger
      if (isScrolledAway(box)) return this.close(false)
      const r = cssRect(box)
      this.panelStyle = `${anchorStyle(r, cssViewport(), 288)}left:${r.left}px;width:${r.width}px;`
    },

    openPanel() {
      this.open = true
      this.active = Math.max(0, this.filtered.findIndex((o) => o.value === this.selected))
      this.$nextTick(() => {
        this.reposition()
        this.$refs.search?.focus({ preventScroll: true })
      })
    },

    toggle() {
      if (this.open) this.close()
      else this.openPanel()
    },

    /** Kutu kaydırılıp gözden çıktığında odak geri verilmez; verilirse sayfa kutuya geri sıçrar. */
    close(refocus = true) {
      if (!this.open) return
      this.open = false
      this.query = ''
      if (refocus) this.$refs.trigger?.focus()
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
      // Seçenekler body'deki paneldedir; olay alanın kendisinden çıkmazsa forma ulaşmaz.
      this.$root.dispatchEvent(new CustomEvent('change', { bubbles: true, detail: { value: this.selected } }))
      this.close()
    },
  }))
}
