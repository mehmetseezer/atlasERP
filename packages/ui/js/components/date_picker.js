/**
 * Alpine.data('atlasDatePicker') — Türkçe takvim açılır paneli (ui::components/datepicker).
 * Değer ISO tarih (YYYY-MM-DD) olarak tutulur ve yerel saatle işlenir; UTC kayması olmaz.
 * Tarih kutuya GG.AA.YYYY düzeninde yazılabilir; panel başlığındaki ay ve yıl kendi listesini açar.
 */
import { anchorStyle, isScrolledAway } from '../lib/anchor.js'
import { cssRect, cssViewport } from '../lib/zoom.js'

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
const DAYS = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz']

const YEARS_PER_PAGE = 12
const MIN_YEAR = 1900
const MAX_YEAR = 2199

const pad = (n) => String(n).padStart(2, '0')
const toIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parseIso = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''))
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

const formatIso = (iso) => {
  const d = parseIso(iso)
  return d ? `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}` : ''
}

/** İki haneli yıl: 20 yıl sonrasına kadar bu yüzyıl, ötesi geçen yüzyıl (doğum tarihi "85" → 1985). */
const fullYear = (text, now) => {
  if (text === undefined) return now.getFullYear()
  const year = Number(text)
  if (text.length === 4) return year
  const century = Math.floor(now.getFullYear() / 100) * 100
  return century + year > now.getFullYear() + 20 ? century - 100 + year : century + year
}

/**
 * Elle yazılan tarihi ISO'ya çevirir; takvimde olmayan ya da anlaşılmayan metinde '' döner.
 * Ayraç nokta, eğik çizgi, tire ya da boşluk olabilir; ayraçsız GGAAYYYY ve GGAAYY de geçer. Yıl yazılmazsa bu yıldır.
 */
export function parseTyped(text, now = new Date()) {
  const s = String(text || '').trim()
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s)
  const m = iso
    ? [s, iso[3], iso[2], iso[1]]
    : /^(\d{1,2})[./\-\s]+(\d{1,2})(?:[./\-\s]+(\d{4}|\d{2}))?$/.exec(s) || /^(\d{2})(\d{2})(\d{4}|\d{2})$/.exec(s)
  if (!m) return ''
  const [day, month, year] = [Number(m[1]), Number(m[2]), fullYear(m[3], now)]
  if (year < MIN_YEAR || year > MAX_YEAR) return ''
  const d = new Date(year, month - 1, day)
  return d.getMonth() === month - 1 && d.getDate() === day ? toIso(d) : ''
}

export function registerDatePicker(Alpine) {
  Alpine.data('atlasDatePicker', (config = {}) => {
    const initial = parseIso(config.value)
    const base = initial || new Date()
    return {
      open: false,
      /** Panelin gösterdiği: 'days' | 'months' | 'years' */
      view: 'days',
      value: initial ? toIso(initial) : '',
      /** Kutudaki metin; yazım bitince GG.AA.YYYY düzenine getirilir. */
      text: initial ? formatIso(toIso(initial)) : '',
      /** Yazılan tarih kabul edilmediyse alanın altında gösterilen açıklama. */
      problem: '',
      /** En son `change` ile duyurulan değer. */
      announced: initial ? toIso(initial) : '',
      min: config.min || '',
      max: config.max || '',
      month: base.getMonth(),
      year: base.getFullYear(),
      panelStyle: '',
      months: MONTHS,
      days: DAYS,

      get yearsFrom() {
        return this.year - (this.year % YEARS_PER_PAGE)
      },

      get monthCells() {
        return MONTHS.map((label, i) => ({
          label,
          index: i,
          selected: this.value.startsWith(`${this.year}-${pad(i + 1)}`),
          disabled: this.outOfRange(`${this.year}-${pad(i + 1)}-01`, `${this.year}-${pad(i + 1)}-31`),
        }))
      },

      get yearCells() {
        return Array.from({ length: YEARS_PER_PAGE }, (_, i) => {
          const year = this.yearsFrom + i
          return { year, selected: this.value.startsWith(`${year}-`), disabled: this.outOfRange(`${year}-01-01`, `${year}-12-31`) }
        })
      },

      get stepLabel() {
        return { days: 'ay', months: 'yıl', years: `${YEARS_PER_PAGE} yıl` }[this.view]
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
            disabled: this.outOfRange(iso, iso),
          })
        }
        return out
      },

      /** [from, to] aralığının tamamı min/max sınırının dışında mı? */
      outOfRange(from, to) {
        return Boolean((this.min && to < this.min) || (this.max && from > this.max))
      },

      /** Oklar görünüme göre ay, yıl ya da yıl sayfası atlar. */
      shift(step) {
        const months = { days: 1, months: 12, years: 12 * YEARS_PER_PAGE }[this.view]
        const d = new Date(this.year, this.month + step * months, 1)
        this.month = d.getMonth()
        this.year = d.getFullYear()
      },

      show(view) {
        this.view = this.view === view ? 'days' : view
      },

      pickMonth(index) {
        this.month = index
        this.view = 'days'
      },

      pickYear(year) {
        this.year = year
        this.view = 'days'
      },

      goTo(iso) {
        const d = parseIso(iso)
        if (!d) return
        this.month = d.getMonth()
        this.year = d.getFullYear()
      },

      reposition() {
        if (!this.open || !this.$refs.trigger) return
        if (isScrolledAway(this.$refs.trigger)) return this.close(false)
        const r = cssRect(this.$refs.trigger)
        const vp = cssViewport()
        const left = Math.min(r.left, vp.width - 296)
        this.panelStyle = `${anchorStyle(r, vp, 340)}left:${Math.max(8, left)}px;`
      },

      openPanel() {
        if (this.open || this.$refs.input?.disabled) return
        this.view = 'days'
        this.goTo(this.value)
        this.open = true
        this.$nextTick(() => this.reposition())
      },

      close(refocus = true) {
        if (!this.open) return
        this.open = false
        if (refocus) this.$refs.input?.focus()
      },

      /** Tarayıcı, sorunlu alan varken formu göndermez; yanlış yazılan tarih sessizce boş kaydedilmez. */
      validate() {
        // Dokunulmamış kayıtlı değer, bugünkü sınırların dışında kalsa bile alandan çıkınca silinmez.
        if (this.text === formatIso(this.value)) {
          this.$refs.input?.setCustomValidity('')
          return ''
        }
        const iso = parseTyped(this.text)
        let problem = ''
        if (this.text.trim() && !iso) problem = 'Geçerli bir tarih yazın. Örnek: 16.12.2026'
        else if (iso && this.min && iso < this.min) problem = `Tarih ${formatIso(this.min)} veya sonrası olmalı.`
        else if (iso && this.max && iso > this.max) problem = `Tarih ${formatIso(this.max)} veya öncesi olmalı.`
        this.value = problem ? '' : iso
        this.$refs.input?.setCustomValidity(problem)
        return problem
      },

      /** Yazarken: takvim yazılanı izler, uyarı yazım bitmeden çıkmaz. */
      typed(text) {
        this.text = text
        this.problem = ''
        this.validate()
        this.goTo(this.value)
        if (this.value) this.view = 'days'
      },

      /** Yazım bitti (alandan çıkış ya da Enter). */
      commit() {
        this.problem = this.validate()
        if (this.value) this.text = formatIso(this.value)
        this.announce()
      },

      announce() {
        if (this.value === this.announced) return
        this.announced = this.value
        // Panel body'ye taşındığından olay düğmeden değil, alanın kökünden çıkar.
        this.$root.dispatchEvent(new CustomEvent('change', { detail: { value: this.value }, bubbles: true }))
      },

      pick(iso) {
        this.text = formatIso(iso)
        this.commit()
        this.close()
      },

      today() {
        const iso = toIso(new Date())
        this.goTo(iso)
        this.pick(iso)
      },

      clear() {
        this.text = ''
        this.commit()
        this.$refs.input?.focus()
      },
    }
  })
}
