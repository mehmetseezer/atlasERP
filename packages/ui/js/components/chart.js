/**
 * Alpine.data('axChart') — ui::components/chart bileşeninin davranışı.
 *
 * Sunucu veriyi `data-chart` ile ve düz tablo olarak verir. Çizim motoru ilk grafikte yüklenir; yüklenemezse tablo
 * görünür kalır. Kullanıcı türü, ölçüyü ve yardımcı çizgileri değiştirebilir; seçimi bu tarayıcıda, sayfaya ve
 * başlığa göre saklanır. Veri bağlantı taşıyorsa tıklanan parça ilgili kayıtları açar.
 */
import { __ } from '../lib/i18n.js'
import * as Turbo from '@hotwired/turbo'
import { CHART_TYPES, chartModel, chartStats, chartTable, chooseType, formatValue, groupColumns, measureColumns, tableColumns, tableSpec, typesFor } from '../lib/chart_model.js'
import { chartOption } from '../lib/chart_option.js'
import { readScopedJson, writeScopedJson } from '../lib/storage_scope.js'

const VIEW_KEY = 'atlas_chart_views'
const COUNT = __('Kayıt sayısı')
let engine
const loadEngine = () => (engine ??= import('../lib/chart_engine.js').catch((error) => {
  engine = undefined
  throw error
}))

/** [[anahtar, seçim], …]; en son kullanılan 100 grafik tutulur. */
export const storeView = (entries, key, view) => [[key, view], ...entries.filter(([k]) => k !== key)].slice(0, 100)

function themeOf(el) {
  const css = getComputedStyle(el)
  const get = (name) => css.getPropertyValue(name).trim()
  const list = (name, n) => Array.from({ length: n }, (_, i) => get(`${name}-${i + 1}`))
  return {
    series: list('--ax-series', 8),
    ramp: list('--ax-ramp', 7),
    neutral: get('--ax-chart-neutral'),
    empty: get('--ax-chart-empty'),
    up: get('--ax-chart-up'),
    down: get('--ax-chart-down'),
    ink: get('--ax-fg'),
    ink2: get('--ax-fg-2'),
    line: get('--ax-border'),
    surface: get('--ax-surface'),
    font: css.fontFamily,
  }
}

// Bazı tarayıcı ve arşivler Türkçe harfli dosya adını bozar.
const fileName = (title) => title.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z\d]+/g, '-').replace(/^-|-$/g, '') || 'grafik'
function save(name, url) {
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
}

/** Bileşenden sonra gelen ilk veri tablosu */
function tableAfter(el) {
  const all = document.querySelectorAll('#main-content table.ax-grid__table')
  return Array.from(all).find((t) => !el.contains(t) && el.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING)
}
function readTable(table) {
  const heads = Array.from(table.tHead?.rows[0]?.cells ?? [])
  // Sütun menüsü başlığa düğme ekler; yalnızca yazı okunur.
  const text = (cell) => {
    const copy = cell.cloneNode(true)
    copy.querySelectorAll('input, select, .ax-colfilter, [role="menu"]').forEach((x) => x.remove())
    return copy.textContent
  }
  const rows = Array.from(table.tBodies[0]?.rows ?? []).map((r) => Array.from(r.cells))
  return tableColumns(heads.map(text), rows.map((r) => r.map(text)), rows.map((r) => r.map((cell) => cell.querySelector('a[href]')?.getAttribute('href') ?? '')))
}
/** Rapor sayfasındaki tablo; sayfa açılamıyorsa (izin, eksik ölçüt) grafik görünmez. */
async function tableFrom(src, nth = 0) {
  const response = await fetch(src, { credentials: 'same-origin', headers: { Accept: 'text/html' } })
  if (!response.ok || response.redirected) return undefined
  return new DOMParser().parseFromString(await response.text(), 'text/html').querySelectorAll('table.ax-grid__table')[nth]
}

export function registerChart(Alpine) {
  Alpine.data('axChart', () => {
    // Alpine'ın izlemesine girmeyenler: çizim nesnesi vekille sarılırsa bozulur, bildirilmemiş alan üst bileşene yazılır.
    const own = {}
    return {
      ready: false,
      failed: false,
      empty: false,
      full: false,
      menu: '',
      asTable: false,
      type: '',
      types: [],
      measure: 0,
      measures: [],
      groupBy: '',
      groupsBy: [],
      average: false,
      trend: false,
      values: false,
      stats: [],
      note: '',

      init() {
        own.spec = JSON.parse(this.$el.dataset.chart || '{}')
        own.key = `${window.location.pathname}|${own.spec.title || ''}`
        const kept = readScopedJson(VIEW_KEY, []).find(([k]) => k === own.key)?.[1] ?? {}
        own.chosen = kept.type || ''
        Object.assign(this, { average: kept.average ?? Boolean(own.spec.average), trend: kept.trend ?? Boolean(own.spec.trend), values: Boolean(kept.values) })
        if (own.spec.table) this.$nextTick(() => setTimeout(() => this.fromTable(kept)))
        else {
          this.measures = (own.spec.measures || []).map((m) => m.label)
          this.measure = Math.max(0, this.measures.indexOf(kept.measure))
          this.start()
        }
        own.theme = new MutationObserver(() => this.draw())
        own.theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
      },

      destroy() {
        own.theme?.disconnect()
        own.size?.disconnect()
        own.seen?.disconnect()
        own.chart?.dispose()
        own.chart = null
        if (this.full) document.documentElement.classList.remove('has-full-chart')
      },

      /** Sunucudan veri gelmeden, sayfadaki tablodan */
      async fromTable(kept) {
        const { label, values, pick, src, nth } = own.spec.table
        const table = src ? await tableFrom(src, nth).catch(() => undefined) : tableAfter(this.$root)
        if (!this.$root.isConnected) return
        const columns = table ? readTable(table) : []
        const numbers = measureColumns(columns)
        own.columns = columns
        own.label = label && columns.some((c) => c.label === label) ? label : columns.find((c) => c.kind !== 'number')?.label
        if (!columns.length || !own.label || (!numbers.length && !pick && !own.spec.table.count)) {
          this.empty = true
          return
        }
        if (pick) {
          this.groupsBy = groupColumns(columns).map((c) => c.label)
          this.groupBy = this.groupsBy.includes(kept.groupBy) ? kept.groupBy : (this.groupsBy.find((x) => /durum|aşama|tür/i.test(x)) ?? this.groupsBy[0] ?? own.label)
        }
        // Sütunlar açıkça verilmişse yan yana seri olur; yoksa her sayı sütunu seçilebilen bir ölçüdür.
        own.fixed = values?.filter((name) => numbers.some((c) => c.label === name))
        if (!own.fixed?.length) {
          own.fixed = undefined
          this.measures = pick ? [COUNT, ...numbers.map((c) => c.label)] : own.spec.table.count ? [COUNT] : numbers.map((c) => c.label)
          const wanted = this.measures.indexOf(kept.measure ?? own.spec.table.measure)
          this.measure = Math.max(0, wanted)
        }
        this.start()
      },

      spec() {
        const { table, measures, ...rest } = own.spec
        if (table) {
          const name = this.measures[this.measure]
          const values = own.fixed ?? (name === COUNT ? [] : [name])
          return { ...rest, ...tableSpec(own.columns, { label: this.groupBy || own.label, values }) }
        }
        return measures?.length ? { ...rest, ...measures[this.measure] } : rest
      },

      start() {
        this.refresh()
        if (this.empty) return
        // Ekrana girmeyen grafik çizilmez; uzun raporlar hızlı açılır.
        own.seen = new IntersectionObserver(
          (entries) => {
            if (!entries.some((e) => e.isIntersecting)) return
            own.seen.disconnect()
            this.mount()
          },
          { rootMargin: '200px' }
        )
        own.seen.observe(this.$root)
      },

      async mount() {
        try {
          const { init } = await loadEngine()
          if (!this.$refs.plot?.isConnected) return
          own.init = init
          own.chart = init(this.$refs.plot, null, { renderer: 'svg' })
          own.chart.on('click', (p) => {
            const href = p.data?.href
            if (!href) return
            const event = p.event?.event
            if (event?.ctrlKey || event?.metaKey) window.open(href, '_blank', 'noopener')
            else Turbo.visit(href)
          })
          this.ready = true
          this.draw()
          own.size = new ResizeObserver(() => {
            cancelAnimationFrame(own.frame)
            own.frame = requestAnimationFrame(() => this.draw(true))
          })
          own.size.observe(this.$refs.plot)
        } catch (error) {
          console.error('Grafik çizilemedi', error)
          this.failed = true
          this.asTable = true
        }
      },

      refresh() {
        const model = chartModel(this.spec())
        own.model = model
        this.empty = model.kind === 'points' ? !model.points.length : !model.labels.length
        this.types = typesFor(model)
        // İlk çizimde tanımdaki tür, sonra kullanıcının seçtiği tür geçerlidir.
        this.type = own.chosen && this.types.includes(own.chosen) ? own.chosen : chooseType(model, own.spec.type || (model.ordered ? 'column' : 'bar'))
        this.stats = own.spec.compact ? [] : chartStats(model, this.type).map((s) => ({ ...s, text: formatValue(s.value, model) }))
        this.note = model.hidden ? __('{hidden} seri gösterilmiyor; tamamı tabloda.', { hidden: model.hidden }) : ''
        this.fillTable()
        this.draw()
      },

      draw(resize = false) {
        const el = this.$refs.plot
        if (!own.chart || this.asTable || !el?.clientWidth || !el.clientHeight) return
        // Yatay çubuk ve ısı haritası satır sayısına göre uzar; kalemler sıkışmaz.
        const rows = ['bar', 'stacked-bar', 'bullet'].includes(this.type) ? Math.min(own.model.labels.length, own.model.kind === 'single' ? own.model.limit : 40) * (this.type === 'bar' && own.model.kind === 'multi' ? 14 * own.model.series.length + 12 : 30) + 36 : this.type === 'heatmap' ? own.model.series.length * 28 + 60 : 0
        this.$root.style.setProperty('--rows', `${rows}px`)
        if (resize || el.clientHeight !== own.chart.getHeight()) own.chart.resize({ animation: { duration: 0 } })
        own.chart.setOption(this.option(el.clientWidth), { notMerge: true })
      },
      option(width, more = {}) {
        return chartOption(own.model, this.type, themeOf(this.$root), {
          average: this.average,
          trend: this.trend,
          values: this.values,
          patterns: window.matchMedia('(forced-colors: active)').matches,
          motion: !window.matchMedia('(prefers-reduced-motion: reduce)').matches && !document.documentElement.classList.contains('no-motion'),
          width,
          height: this.$refs.plot.clientHeight,
          ...more,
        })
      },

      fillTable() {
        const table = this.$refs.table?.querySelector('table')
        if (!table) return
        const { heads, rows } = chartTable(own.model)
        const line = (cells, tag) => {
          const tr = document.createElement('tr')
          cells.forEach((text, i) => {
            const cell = document.createElement(i === 0 && tag === 'td' ? 'th' : tag)
            if (i === 0 && tag === 'td') cell.scope = 'row'
            if (i > 0) cell.className = 'ax-num'
            cell.textContent = text
            tr.append(cell)
          })
          return tr
        }
        table.tHead.replaceChildren(line(heads, 'th'))
        table.tBodies[0].replaceChildren(...rows.map((r) => line(r, 'td')))
      },

      nameOf: (type) => CHART_TYPES[type]?.label ?? type,
      iconOf: (type) => `ti ti-${CHART_TYPES[type]?.icon ?? 'chart-bar'}`,
      get canTrend() {
        return this.types.length > 0 && own.model?.kind === 'single' && ['column', 'line', 'area', 'step'].includes(this.type) && own.model.labels.length > 2
      },
      get canAverage() {
        return this.types.length > 0 && own.model?.kind === 'single' && ['column', 'bar', 'line', 'area', 'step'].includes(this.type) && own.model.labels.length > 1
      },

      pick(type) {
        own.chosen = type
        this.type = type
        this.menu = ''
        this.asTable = false
        this.keep()
        this.$nextTick(() => this.draw())
      },
      setMeasure(value) {
        this.measure = Number(value)
        this.keep()
        this.refresh()
      },
      setGroup(value) {
        this.groupBy = value
        this.keep()
        this.refresh()
      },
      flip(name) {
        this[name] = !this[name]
        this.keep()
        this.draw()
      },
      keep() {
        const view = { type: own.chosen, measure: this.measures[this.measure], groupBy: this.groupBy, average: this.average, trend: this.trend, values: this.values }
        writeScopedJson(VIEW_KEY, storeView(readScopedJson(VIEW_KEY, []), own.key, view))
      },

      toggleTable() {
        if (this.failed) return
        this.asTable = !this.asTable
        this.$nextTick(() => this.draw(true))
      },
      toggleFull() {
        this.full = !this.full
        this.menu = ''
        document.documentElement.classList.toggle('has-full-chart', this.full)
        this.$nextTick(() => this.draw(true))
      },
      escape() {
        if (this.menu) this.menu = ''
        else if (this.full) this.toggleFull()
      },

      savePng() {
        this.menu = ''
        if (!own.init) return
        const box = document.createElement('div')
        const [width, height] = [Math.max(960, this.$refs.plot.clientWidth), Math.max(420, this.$refs.plot.clientHeight)]
        const copy = own.init(box, null, { renderer: 'canvas', width, height })
        copy.setOption({ ...this.option(width, { motion: false }), animation: false })
        save(`${fileName(own.spec.title || '')}.png`, copy.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: themeOf(this.$root).surface }))
        copy.dispose()
      },
      saveCsv() {
        this.menu = ''
        const { heads, rows } = chartTable(own.model)
        // Formül olarak çalışabilecek hücre metin yapılır.
        const cell = (v) => `"${(/^[=+@\t]/.test(v) || /^-(?!\d)/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`
        const url = URL.createObjectURL(new Blob([`\uFEFF${[heads, ...rows].map((r) => r.map((v) => cell(String(v))).join(';')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }))
        save(`${fileName(own.spec.title || '')}.csv`, url)
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      },
    }
  })

  /** Liste sayfasındaki "Grafik" düğmesi: ekrandaki satırları seçilen sütuna göre özetleyen grafiği tablonun üstüne koyar. */
  Alpine.data('axListChart', () => ({
    shown: false,
    possible: false,
    init() {
      this.$nextTick(() => setTimeout(() => (this.possible = Boolean(this.grid()?.querySelector('tbody td:not([colspan])')))))
    },
    destroy() {
      this.$refs.shell?._figure?.remove()
    },
    // Canlı yenileme: grafik sunucunun HTML'inde yoktur; çıkarılır ve yeni satırlarla yeniden çizilir.
    beforeRefresh() {
      this.$refs.shell?._figure?.remove()
    },
    afterRefresh() {
      this.possible = Boolean(this.grid()?.querySelector('tbody td:not([colspan])'))
      if (this.shown) this.show()
    },
    grid: () => document.querySelector('#main-content .ax-grid'),
    toggle() {
      this.shown = !this.shown
      if (this.shown) this.show()
      else this.$refs.shell._figure?.remove()
    },
    show() {
      const shell = this.$refs.shell
      if (!this.grid()) return
      shell._figure = shell.content.firstElementChild.cloneNode(true)
      this.grid().before(shell._figure)
    },
  }))
}
