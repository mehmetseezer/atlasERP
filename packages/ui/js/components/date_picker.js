/**
 * Alpine.data('atlasDatePicker') — Türkçe takvim açılır paneli (ui::components/datepicker).
 * Değer ISO tarih (YYYY-MM-DD) olarak tutulur ve yerel saatle işlenir; UTC kayması olmaz.
 */
import { cssRect, cssViewport } from '../lib/zoom.js'

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
const DAYS = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz']

const pad = (n) => String(n).padStart(2, '0')
const toIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parseIso = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''))
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

export function registerDatePicker(Alpine) {
  Alpine.data('atlasDatePicker', (config = {}) => {
    const initial = parseIso(config.value)
    const base = initial || new Date()
    return {
      open: false,
      value: initial ? toIso(initial) : '',
      min: config.min || '',
      max: config.max || '',
      month: base.getMonth(),
      year: base.getFullYear(),
      panelStyle: '',
      months: MONTHS,
      days: DAYS,

      get title() {
        return `${MONTHS[this.month]} ${this.year}`
      },

      get display() {
        const d = parseIso(this.value)
        return d ? `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}` : ''
      },

      get cells() {
        const first = new Date(this.year, this.month, 1)
        const offset = (first.getDay() + 6) % 7
        const count = new Date(this.year, this.month + 1, 0).getDate()
        const today = toIso(new Date())
        const out = []
        for (let i = 0; i < offset; i++) out.push({ key: `e${i}`, empty: true })
        for (let day = 1; day <= count; day++) {
          const iso = toIso(new Date(this.year, this.month, day))
          out.push({
            key: iso,
            day,
            iso,
            today: iso === today,
            selected: iso === this.value,
            // Boolean şart: Alpine `:disabled="''"` değerini devre dışı sayar.
            disabled: Boolean((this.min && iso < this.min) || (this.max && iso > this.max)),
          })
        }
        return out
      },

      shift(step) {
        const d = new Date(this.year, this.month + step, 1)
        this.month = d.getMonth()
        this.year = d.getFullYear()
      },

      reposition() {
        if (!this.open || !this.$refs.trigger) return
        const r = cssRect(this.$refs.trigger)
        const vp = cssViewport()
        const height = 340
        const openUp = vp.height - r.bottom < height && r.top > height
        const top = openUp ? Math.max(8, r.top - height - 4) : r.bottom + 4
        const left = Math.min(r.left, vp.width - 296)
        this.panelStyle = `position:fixed;top:${top}px;left:${Math.max(8, left)}px;z-index:90;`
      },

      toggle() {
        this.open = !this.open
        if (this.open) this.$nextTick(() => this.reposition())
      },

      close() {
        if (!this.open) return
        this.open = false
        this.$refs.trigger?.focus()
      },

      pick(iso) {
        this.value = iso
        this.$dispatch('change', { value: iso })
        this.close()
      },

      today() {
        const d = new Date()
        this.month = d.getMonth()
        this.year = d.getFullYear()
        this.pick(toIso(d))
      },

      clear() {
        this.value = ''
        this.$dispatch('change', { value: '' })
      },
    }
  })
}
