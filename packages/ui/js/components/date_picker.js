/**
 * Alpine.data('atlasDatePicker') — Türkçe takvim açılır paneli (ui::components/datepicker).
 * Değer ISO tarih (YYYY-MM-DD) olarak tutulur ve yerel saatle işlenir; UTC kayması olmaz.
 * Tarih kutuya GG.AA.YYYY düzeninde ya da kısaltmayla (b, 15, 1503, +30, +2h) yazılabilir; panel
 * başlığındaki ay ve yıl kendi listesini açar. Klavye düzeni D365'teki gibidir: aşağı ok takvime geçer,
 * oklar günü, Page Up/Down ayı, Shift ile yılı değiştirir; T bugünü seçer, C temizler.
 */
import { anchorStyle, isScrolledAway } from '../lib/anchor.js'
import { cssRect, cssViewport } from '../lib/zoom.js'

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
const DAYS = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz']

const LONG_DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi']

const WEEKS = 6
const PANEL_WIDTH = 320
const PANEL_HEIGHT = 400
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

const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

/** Ay ekler; hedef ayda o gün yoksa ayın son günü verilir (31 Ocak + 1 ay = 28 Şubat). */
export function addMonths(d, n) {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate()
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last))
}

/** ISO 8601 hafta numarası: hafta pazartesi başlar, yılın ilk perşembesini içeren hafta 1'dir. */
export function isoWeek(d) {
  const thursday = addDays(d, 3 - ((d.getDay() + 6) % 7))
  const first = new Date(thursday.getFullYear(), 0, 4)
  // Yaz saati geçişi bir saat kaydırabilir; yuvarlama bunu giderir.
  return 1 + Math.round(((thursday - first) / 86_400_000 - 3 + ((first.getDay() + 6) % 7)) / 7)
}

const WORDS = { b: 0, t: 0, bugün: 0, bugun: 0, d: -1, dün: -1, dun: -1, y: 1, yarın: 1, yarin: 1 }
const UNITS = {
  g: (d, n) => addDays(d, n),
  h: (d, n) => addDays(d, 7 * n),
  a: (d, n) => addMonths(d, n),
  y: (d, n) => addMonths(d, 12 * n),
}

/** Kısaltma: bugün/dün/yarın (b, d, y), bugüne göre +30, -2h, +1a, +1y (gün, hafta, ay, yıl). Değilse null. */
function parseShortcut(s, now) {
  const word = s.toLocaleLowerCase('tr')
  if (Object.hasOwn(WORDS, word)) return addDays(now, WORDS[word])
  const m = /^([+-])\s*(\d{1,4})\s*([ghay])?$/.exec(word)
  return m ? UNITS[m[3] || 'g'](now, Number(m[1] + m[2])) : null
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
 * Ayraç nokta, eğik çizgi, tire ya da boşluk olabilir; ayraçsız GGAAYYYY, GGAAYY, GGAA ve GG de geçer.
 * Yazılmayan ay ve yıl bugününkidir. Kısaltmalar için parseShortcut'a bakın.
 */
export function parseTyped(text, now = new Date()) {
  const s = String(text || '').trim()
  const quick = parseShortcut(s, now)
  if (quick) return quick.getFullYear() < MIN_YEAR || quick.getFullYear() > MAX_YEAR ? '' : toIso(quick)
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s)
  const m = iso
    ? [s, iso[3], iso[2], iso[1]]
    : /^(\d{1,2})[./\-\s]+(\d{1,2})(?:[./\-\s]+(\d{4}|\d{2}))?$/.exec(s) || /^(\d{2})(\d{2})(\d{4}|\d{2})?$/.exec(s) || /^(\d{1,2})$/.exec(s)
  if (!m) return ''
  const [day, month, year] = [Number(m[1]), m[2] ? Number(m[2]) : now.getMonth() + 1, fullYear(m[3], now)]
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
      /** Klavyenin üzerinde durduğu gün. */
      cursor: toIso(base),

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
        const start = addDays(first, -((first.getDay() + 6) % 7))
        const today = toIso(new Date())
        // Altı hafta sabittir: ay değişince panelin boyu oynamaz. Komşu ayların günleri soluk görünür ve seçilebilir.
        const out = Array.from({ length: WEEKS * 7 }, (_, i) => {
          const d = addDays(start, i)
          const iso = toIso(d)
          return {
            key: iso,
            day: d.getDate(),
            iso,
            label: `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} ${LONG_DAYS[d.getDay()]}`,
            outside: d.getMonth() !== this.month,
            weekend: d.getDay() % 6 === 0,
            today: iso === today,
            selected: iso === this.value,
            // Boolean şart: Alpine `:disabled="''"` değerini devre dışı sayar.
            disabled: this.outOfRange(iso, iso),
          }
        })
        return out
      },

      get weeks() {
        const cells = this.cells
        return Array.from({ length: WEEKS }, (_, i) => {
          const days = cells.slice(i * 7, i * 7 + 7)
          return { key: days[0].iso, no: isoWeek(parseIso(days[0].iso)), days }
        })
      },

      /** Hazır seçimler (bugüne göre); sınır dışında kalan seçilemez. */
      get presets() {
        const now = new Date()
        return [
          { label: 'Yarın', date: addDays(now, 1) },
          { label: '+1 hafta', date: addDays(now, 7) },
          { label: '+30 gün', date: addDays(now, 30) },
          { label: 'Ay sonu', date: new Date(now.getFullYear(), now.getMonth() + 1, 0) },
        ].map(({ label, date }) => {
          const iso = toIso(date)
          return { label, iso, title: formatIso(iso), disabled: this.outOfRange(iso, iso) }
        })
      },

      get todayDisabled() {
        const iso = toIso(new Date())
        return this.outOfRange(iso, iso)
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
        const left = Math.min(r.left, vp.width - PANEL_WIDTH - 8)
        this.panelStyle = `${anchorStyle(r, vp, PANEL_HEIGHT)}left:${Math.max(8, left)}px;`
      },

      openPanel() {
        if (this.open || this.$refs.input?.disabled) return
        this.view = 'days'
        this.cursor = this.value || toIso(new Date())
        this.goTo(this.cursor)
        this.open = true
        this.$nextTick(() => this.reposition())
      },

      /** Kutuda aşağı ok: takvimi açar ve odağı güne taşır. */
      enterGrid() {
        this.openPanel()
        this.view = 'days'
        this.moveTo(this.value ? parseIso(this.value) : new Date())
      },

      moveTo(date) {
        if (date.getFullYear() < MIN_YEAR || date.getFullYear() > MAX_YEAR) return
        this.cursor = toIso(date)
        this.goTo(this.cursor)
        this.$nextTick(() => this.$refs.grid?.querySelector(`[data-iso="${this.cursor}"]`)?.focus())
      },

      gridKey(event) {
        if (event.ctrlKey || event.metaKey || event.altKey) return
        const at = parseIso(this.cursor)
        const weekday = (at.getDay() + 6) % 7
        const months = event.shiftKey ? 12 : 1
        const target = {
          ArrowLeft: () => addDays(at, -1),
          ArrowRight: () => addDays(at, 1),
          ArrowUp: () => addDays(at, -7),
          ArrowDown: () => addDays(at, 7),
          Home: () => addDays(at, -weekday),
          End: () => addDays(at, 6 - weekday),
          PageUp: () => addMonths(at, -months),
          PageDown: () => addMonths(at, months),
        }[event.key]
        if (target) this.moveTo(target())
        else if (event.key === 'Enter' || event.key === ' ') this.pick(this.cursor)
        else if (/^t$/i.test(event.key)) this.today()
        else if (/^c$/i.test(event.key)) {
          this.clear()
          this.close()
        } else return
        event.preventDefault()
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
        if (this.outOfRange(iso, iso)) return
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
