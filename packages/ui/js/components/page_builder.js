/**
 * Alpine.data('axPageBuilder') — sayfa tasarımı (apps/server pages/builder/page, Mimari Kitapçık 14.4).
 * Sayfa ağacı buradadır; tuvali her değişiklikte sunucu gerçek Edge partial'larıyla çizer ve Turbo Frame'e koyar.
 * Tuvaldeki listelerin yolu (data-list: "", "0.", "0.2.") ağaçtaki yeri gösterir. Sürüklerken bloklar yerinde kalır,
 * bırakılacak yer çizgiyle görünür (page_drop.js). Ağaç değişince tuval hemen yeniden dizilir (arrange), içerik ardından
 * sunucudan gelir. Klavyeyle: paletteki düğme ekler, bloktaki düğme seçer, panelden taşınır ve silinir.
 */
import { __ } from '../lib/i18n.js'
import Sortable from 'sortablejs'
import { words } from './module_builder.js'
import { withSaving } from './module_builder_save.js'
import { conditionsFor, openConditions, rowKey as key, valuesFor, VALUED, writeConditions } from './page_conditions.js'
import { heightOf, levelOf, listUnder, placeIn } from './page_drop.js'

const DATA = ['stat-card', 'data-table', 'chart', 'form-field', 'progress', 'records', 'board', 'calendar', 'summary']
const GROUPABLE = ['enum', 'ref', 'bool', 'date']
const DEFAULTS = {
  'alert': { variant: 'info', message: __('Açıklama') },
  'badge': { text: __('Etiket'), variant: 'info' },
  'button': { text: __('Düğme'), variant: 'secondary', href: '/' },
  'empty-state': { title: __('Başlık') },
  'heading': { text: __('Başlık') },
  'paragraph': { text: __('Metin') },
  'text-list': { items: __('İlk madde\nİkinci madde') },
  'tag': { text: __('Künye') },
  'shortcuts': { title: __('Kısayollar'), items: __('Ana sayfa | /') },
  'progress-bar': { label: __('İlerleme'), value: '50', showValue: true },
}
/** Boş değerler tanıma yazılmaz. */
const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null))
/** Taşımayı SortableJS yürütür; listeler sıralamaz, bırakılan yeri tuval hesaplar. */
const CARRY = { sort: false, forceFallback: true, fallbackOnBody: true, fallbackTolerance: 4, emptyInsertThreshold: 0 }
/** Koda eklenebilen örnekler */
const SNIPPETS = {
  css: {
    hover: '&:hover {\n  box-shadow: 0 4px 12px rgb(0 0 0 / 15%);\n}',
    title: 'h2, h3 {\n  color: var(--ax-primary);\n  font-size: 18px;\n}',
    table: 'tbody tr:nth-child(even) {\n  background: var(--ax-surface-2);\n}',
    phone: '@media (max-width: 639px) {\n  font-size: 13px;\n}',
  },
  js: {
    click: __('el.addEventListener(\'click\', () => {\n  window.dispatchEvent(new CustomEvent(\'atlas:toast\', { detail: { type: \'info\', message: \'Tıklandı\' } }))\n}, { signal })'),
    refresh: __('// Sayfayı dakikada bir yeniler\nconst timer = setInterval(() => location.reload(), 60_000)\nsignal.addEventListener(\'abort\', () => clearInterval(timer))'),
    mark: __('// İçinde "Gecikti" geçen satırları kalın yazar\nfor (const row of el.querySelectorAll(\'tbody tr\')) {\n  if (row.textContent.includes(\'Gecikti\')) row.style.fontWeight = \'600\'\n}'),
  },
}

export function registerPageBuilder(Alpine) {
  Alpine.data('axPageBuilder', () =>
    withSaving({
      kind: 'page',
      mode: 'create',
      module: '',
      head: { id: '', title: '', icon: '' },
      autoId: true,
      blocks: [],
      /** Sorgu tasarımcısında kurulan birleşik kaynaklar; burada değişmez */
      joins: [],
      sources: [],
      palette: {},
      looks: {},
      /** Paletteki öğeler: ad → { label, type, given } */
      items: {},
      /** Palet araması */
      find: '',
      /** Özellik panelinin açık bölümü: settings, style, code */
      pane: 'settings',
      /** Seçili bloğun ağaçtaki yolu */
      at: '',
      history: [],
      /** Son değişiklik yerleşimdi; sunucu reddederse geri alınır */
      dragged: false,
      reverted: false,
      /** Sunucu son çizimi kabul etmedi */
      refused: false,
      settled: '',
      timer: undefined,
      maxDepth: 3,
      /** Son istenen çizimde yol → blok anahtarı */
      drawing: {},
      /** Sürükleme sürerken: { finish, resume } */
      carrying: undefined,

      init() {
        const s = JSON.parse(this.$root.dataset.state || '{}')
        this.mode = s.mode || 'create'
        this.module = s.module || ''
        this.sources = s.sources || []
        this.palette = s.palette || {}
        this.looks = s.looks || {}
        this.items = Object.fromEntries((s.groups || []).flatMap((g) => g.items.map((x) => [x.id, x])))
        this.maxDepth = s.maxDepth || this.maxDepth
        const p = s.page
        this.joins = p?.joins || []
        if (p) {
          this.autoId = false
          this.head = { id: p.id, title: p.title, icon: p.icon || '' }
        }
        this.blocks = p ? p.blocks.map((b) => this.open(b)) : [this.create('section', { columns: 4 }), this.create('section', { columns: 2 })]
        this.settled = JSON.stringify(this.blocks)
        if (!this.$refs.canvas) return
        this.$refs.canvas.addEventListener('turbo:frame-load', () => this.drawn())
        this.$refs.canvas.addEventListener('turbo:before-frame-render', (event) => this.replacing(event))
        this.$root.addEventListener('turbo:before-fetch-response', (event) => this.received(event))
        this.sortPalette()
        this.$watch('blocks', () => this.changed())
        this.draw()
      },

      destroy() {
        clearTimeout(this.timer)
        this.carrying?.finish()
        for (const list of this.$refs.palette?.querySelectorAll('[data-group]') || []) Sortable.get(list)?.destroy()
        this.letGo()
      },
      /** Sayfanın adı, kodu ve simgesi: hiçbir blok seçili değilken görünür. */
      settings() {
        this.at = ''
        this.mark()
      },
      /** Adsız sayfa kaydedilmez; ad kutusuna dönülür. */
      review() {
        if (this.head.title.trim()) return this.preview()
        this.error = __('Kaydetmeden önce sayfaya bir ad verin.')
        this.$refs.name?.focus()
      },

      // --- Ağaç ---
      /** Dosyadaki bloğu panelin düzenlediği biçime açar. */
      open(b) {
        const node = this.create(b.type, b)
        node.style = { ...b.style }
        if (b.type === 'section') node.blocks = b.blocks.map((x) => this.open(x))
        if (b.sort) Object.assign(node, { sort: b.sort.replace(/^-/, ''), descending: b.sort.startsWith('-') })
        if (b.where) node.where = openConditions(b.where)
        if (b.type === 'summary') Object.assign(node, { groups: [...b.groups], values: b.values.map((v) => ({ key: key(), field: v.field || '', calc: v.calc || '' })) })
        if (b.type === 'static') node.props = { ...b.props }
        return node
      },
      create(type, given = {}) {
        const base = { key: key(), type, span: 1, name: '', style: {}, css: '', js: '' }
        if (type === 'section') return { ...base, title: '', columns: 1, look: '', closed: false, ...given, blocks: [] }
        if (!DATA.includes(type) && type !== 'static') return { ...base, type: 'static', block: type, props: { ...DEFAULTS[type] } }
        if (type === 'static') return { ...base, ...given, props: {} }
        const source = given.source || this.sourceFor(type, given.look)
        const shape = {
          'stat-card': { measure: '', calc: '', icon: '', color: '' },
          'data-table': { columns: [], sort: '', descending: false, limit: 10 },
          'chart': { group: '', split: '', measure: '', calc: '', against: '', target: '', average: false, trend: false, size: '', look: '', period: '', limit: 12 },
          'form-field': { field: '', label: '' },
          'progress': { measure: '', color: '' },
          'records': { look: '', main: '', detail: '', badge: '', date: '', sort: '', descending: false, limit: 10 },
          'board': { group: '', main: '', detail: '', measure: '', limit: 10 },
          'calendar': { date: '', main: '' },
          'summary': { groups: [], values: [], period: '', ranked: false, limit: 100 },
        }[type]
        return { ...base, title: '', ...shape, source, ...(given.source ? {} : this.fresh(type, source, given.look)), ...given, where: [] }
      },
      /** Paletteki öğeden yeni blok */
      make(id) {
        const item = this.items[id]
        if (!item?.type) return this.create(id)
        const node = this.open({ type: item.type, ...item.given, ...(item.type === 'section' ? { blocks: item.given.blocks || [] } : {}) })
        this.starter(node)
        return node
      },
      /** Oran bloğu koşulsuz anlamsızdır: ilk seçim alanının ilk değeriyle başlar. */
      starter(node) {
        if (node.type !== 'progress' || node.where.length) return
        const fields = this.fieldsOf(node.source)
        const f = fields.find((x) => x.kind === 'enum') || fields[0]
        if (f) node.where.push({ key: key(), field: f.name, ...(f.kind === 'enum' ? { is: 'in', values: Object.keys(f.options || {}).slice(0, 1) } : { is: 'filled', values: [] }) })
      },
      /** Bloğun istediği türden alanı olan ilk kaynak */
      sourceFor(type, look) {
        const kinds = type === 'board' ? ['enum'] : type === 'calendar' || this.needs(look, 'date') ? ['date'] : this.needs(look, 'measure') ? ['number'] : undefined
        return ((kinds && this.sources.find((s) => s.fields.some((f) => kinds.includes(f.kind)))) || this.sources[0])?.id || ''
      },
      /** Kaynağa göre ilk seçimler */
      fresh(type, source, look) {
        const fields = this.fieldsOf(source)
        const only = (kinds) => fields.find((f) => kinds.includes(f.kind))?.name || ''
        const first = (kinds) => only(kinds) || fields[0]?.name || ''
        if (type === 'data-table') return { columns: fields.slice(0, 4).map((f) => f.name), sort: '', descending: false }
        if (type === 'chart') {
          const group = this.needs(look, 'date') ? first(['date']) : first(GROUPABLE)
          const numbers = fields.filter((f) => f.kind === 'number').map((f) => f.name)
          return {
            group,
            split: this.needs(look, 'split') ? fields.find((f) => GROUPABLE.includes(f.kind) && f.name !== group)?.name || fields.find((f) => f.name !== group)?.name || '' : '',
            measure: this.needs(look, 'measure') ? numbers[0] || '' : '',
            against: this.needs(look, 'against') ? numbers[1] || numbers[0] || '' : '',
          }
        }
        if (type === 'form-field') return { field: first(GROUPABLE) }
        if (type === 'records') {
          const date = only(['date'])
          // Zaman çizelgesi yeniden eskiye gider.
          return { main: first(['text']), detail: '', badge: only(['enum']), date, sort: look === 'timeline' ? date : '', descending: look === 'timeline' && Boolean(date) }
        }
        if (type === 'board') return { group: only(['enum']), main: first(['text']), detail: '', measure: '' }
        if (type === 'summary') return { groups: [first(GROUPABLE)].filter(Boolean), values: [{ key: key(), field: '', calc: '' }, ...fields.filter((f) => f.kind === 'number').slice(0, 1).map((f) => ({ key: key(), field: f.name, calc: '' }))] }
        if (type === 'calendar') return { date: only(['date']), main: first(['text']) }
        return { measure: '' }
      },
      /** Grafik türünün istediği ayar: date, split, single (kırılım almaz), measure, against, target */
      needs(look, what) {
        return Boolean(this.looks[look]?.needs?.includes(what))
      },
      /** Yeni türün istemediği ayarlar silinir, istedikleri doldurulur. */
      lookChanged() {
        const node = this.node
        const fresh = this.fresh('chart', node.source, node.look)
        if (this.needs(node.look, 'date') && this.fieldOf(node.group)?.kind !== 'date') node.group = fresh.group
        if (this.needs(node.look, 'single')) node.split = ''
        if (node.split === node.group) node.split = ''
        if (this.needs(node.look, 'split') && !node.split) node.split = fresh.split === node.group ? '' : fresh.split
        if (this.needs(node.look, 'measure') && !node.measure) node.measure = fresh.measure
        node.against = this.needs(node.look, 'against') ? node.against || fresh.against : ''
        if (this.needs(node.look, 'target') && !node.target) node.target = 100
      },
      fieldsOf(source, kinds) {
        const fields = this.sources.find((s) => s.id === source)?.fields || []
        return kinds ? fields.filter((f) => kinds.includes(f.kind)) : fields
      },
      sourceChanged() {
        Object.assign(this.node, this.fresh(this.node.type, this.node.source, this.node.look), this.node.where ? { where: [] } : {})
        this.starter(this.node)
      },
      /** "0.2." → o bölümün blokları */
      listAt(path) {
        return path
          .split('.')
          .filter(Boolean)
          .reduce((list, i) => list[Number(i)]?.blocks || [], this.blocks)
      },
      place(path) {
        const parts = path.split('.')
        const index = Number(parts.pop())
        const parent = parts.length ? `${parts.join('.')}.` : ''
        return { parent, index, list: this.listAt(parent) }
      },
      get node() {
        if (this.at === '') return undefined
        const { list, index } = this.place(this.at)
        return list[index]
      },
      matches(label) {
        return label.toLocaleLowerCase('tr-TR').includes(this.find.trim().toLocaleLowerCase('tr-TR'))
      },
      group(labels) {
        return labels.some((label) => this.matches(label))
      },
      add(type) {
        // Seçili bölümün içine, seçili bloğun arkasına, seçim yoksa sayfanın sonuna eklenir.
        const node = this.make(type)
        const selected = this.node
        const { parent, index } = !selected ? { parent: '', index: this.blocks.length - 1 } : selected.type === 'section' ? { parent: `${this.at}.`, index: selected.blocks.length - 1 } : this.place(this.at)
        this.insert(node, parent, index + 1)
      },
      insert(node, parent, index) {
        this.listAt(parent).splice(index, 0, node)
        this.at = `${parent}${index}`
      },
      /** Bloğu taşır; hedef yol, blok yerinden alınmadan önceki ağaca göredir. */
      relocate(from, index, to, target) {
        const source = this.listAt(from)
        const list = this.listAt(to)
        const [node] = source.splice(index, 1)
        list.splice(target, 0, node)
        this.at = this.pathOf(node.key) || ''
      },
      pathOf(k, list = this.blocks, prefix = '') {
        for (const [i, b] of list.entries()) {
          if (b.key === k) return `${prefix}${i}`
          const inner = b.blocks && this.pathOf(k, b.blocks, `${prefix}${i}.`)
          if (inner) return inner
        }
        return ''
      },
      shift(step) {
        const { parent, index, list } = this.place(this.at)
        const to = index + step
        if (to >= 0 && to < list.length) this.relocate(parent, index, parent, to)
      },
      /** Bölümler arası taşıma (klavye): boş hedef sayfanın kendisidir. */
      get homes() {
        const inside = (path) => path === this.at || path.startsWith(`${this.at}.`)
        const visit = (list, prefix, name) =>
          list.flatMap((b, i) =>
            b.type === 'section' && !inside(`${prefix}${i}`)
              ? [{ value: `${prefix}${i}.`, label: `${name}${b.title || __('Bölüm {value}', { value: i + 1 })}` }, ...visit(b.blocks, `${prefix}${i}.`, `${name}${b.title || __('Bölüm {value}', { value: i + 1 })} / `)]
              : []
          )
        return [{ value: '', label: __('Sayfa') }, ...visit(this.blocks, '', '')]
      },
      get home() {
        return this.at === '' ? '' : this.place(this.at).parent
      },
      moveTo(parent) {
        const from = this.place(this.at)
        if (parent !== from.parent) this.relocate(from.parent, from.index, parent, this.listAt(parent).length)
      },
      duplicate() {
        const { parent, index, list } = this.place(this.at)
        const copy = this.open(this.block(list[index]))
        this.rename(copy)
        this.insert(copy, parent, index + 1)
      },
      drop() {
        const { list, index } = this.place(this.at)
        list.splice(index, 1)
        this.at = ''
      },
      // --- Stil ve kod ---
      names(list = this.blocks) {
        return list.flatMap((b) => [b.name, ...(b.blocks ? this.names(b.blocks) : [])]).filter(Boolean)
      },
      freeName(node, taken) {
        const stem = words(this.nodeLabel(node)).join('-') || 'oge'
        let n = 1
        while (taken.has(`${stem}-${n}`)) n++
        return `${stem}-${n}`
      },
      /** Kopyadaki öğeler yeni ad alır; CSS ve JS kopyayla gelir. */
      rename(node, taken = new Set(this.names())) {
        if (node.name) {
          node.name = this.freeName(node, taken)
          taken.add(node.name)
        }
        for (const b of node.blocks || []) this.rename(b, taken)
      },
      /** Kod yazılan öğe adsızsa ad alır. */
      codeChanged() {
        if (!this.node.name && (this.node.css.trim() || this.node.js.trim())) this.node.name = this.freeName(this.node, new Set(this.names()))
      },
      snippet(language, id) {
        const text = SNIPPETS[language][id]
        if (!text) return
        this.node[language] = [this.node[language].trimEnd(), text].filter(Boolean).join('\n\n')
        this.codeChanged()
      },
      /** Sekme tuşu girinti ekler; Escape'ten sonra kutudan çıkar. */
      tab(event) {
        const box = event.target
        if (event.key === 'Escape') this.leaveCode = true
        if (event.key !== 'Tab') return
        if (event.shiftKey || this.leaveCode) {
          this.leaveCode = false
          return
        }
        event.preventDefault()
        box.setRangeText('  ', box.selectionStart, box.selectionEnd, 'end')
        box.dispatchEvent(new Event('input', { bubbles: true }))
      },
      titleChanged() {
        if (this.autoId) this.head.id = words(this.head.title).join('-')
      },

      // --- Koşullar ---
      addCondition() {
        const f = this.fieldsOf(this.node.source).find((x) => x.kind === 'enum') || this.fieldsOf(this.node.source)[0]
        if (f) this.node.where.push({ key: key(), field: f.name, is: this.conditionsOf(f.name)[0].value, values: [] })
      },
      fieldOf(name) {
        return this.fieldsOf(this.node?.source).find((f) => f.name === name)
      },
      conditionsOf(name) {
        return conditionsFor(this.fieldOf(name)?.kind)
      },
      needsValue: (is) => VALUED.includes(is),
      conditionChanged(c) {
        c.values = []
        if (!this.conditionsOf(c.field).some((x) => x.value === c.is)) c.is = this.conditionsOf(c.field)[0].value
      },
      valuesOf(name) {
        return valuesFor(this.fieldOf(name))
      },
      toggleGroup(name, on) {
        this.node.groups = on ? [...this.node.groups, name] : this.node.groups.filter((x) => x !== name)
      },
      toggleColumn(name, on) {
        this.node.columns = on ? [...this.node.columns, name] : this.node.columns.filter((x) => x !== name)
      },

      // --- Tanım ---
      block(b) {
        const style = compact(b.style)
        const base = {
          type: b.type,
          ...(Number(b.span) > 1 ? { span: Number(b.span) } : {}),
          ...compact({ name: b.name.trim(), css: b.css.trim(), js: b.js.trim() }),
          ...(Object.keys(style).length ? { style } : {}),
        }
        if (b.type === 'section') return { ...base, ...compact({ title: b.title.trim(), look: b.look }), columns: b.look === 'tabs' ? 1 : Number(b.columns), ...(b.look === 'accordion' && b.closed ? { closed: true } : {}), blocks: b.blocks.map((x) => this.block(x)) }
        if (b.type === 'static') return { ...base, block: b.block, props: compact(b.props) }
        if (b.type === 'form-field') return { ...base, source: b.source, field: b.field, ...compact({ label: b.label.trim() }) }
        const where = writeConditions(b.where)
        return {
          ...base,
          source: b.source,
          ...compact({ title: b.title.trim() }),
          ...(b.columns ? { columns: [...b.columns] } : {}),
          ...(b.groups ? { groups: [...b.groups], values: b.values.map((v) => compact({ field: v.field, calc: v.field ? v.calc : '' })), ...(b.period ? { period: b.period } : {}), ...(b.ranked ? { ranked: true } : {}) } : {}),
          ...compact({ look: b.look, group: b.group, split: b.split, against: b.against, size: b.size, main: b.main, detail: b.detail, badge: b.badge, date: b.date, measure: b.measure, icon: b.icon, color: b.color }),
          // Tarihi olmayan grupta dönem, alanı olmayan kutucukta hesap anlamsızdır.
          ...(b.period && this.fieldsOf(b.source).find((f) => f.name === b.group)?.kind === 'date' ? { period: b.period } : {}),
          ...(b.calc && b.measure ? { calc: b.calc } : {}),
          ...(Number(b.target) > 0 ? { target: Number(b.target) } : {}),
          ...(b.average ? { average: true } : {}),
          ...(b.trend ? { trend: true } : {}),
          ...(b.sort ? { sort: `${b.descending ? '-' : ''}${b.sort}` } : {}),
          ...(b.limit ? { limit: Number(b.limit) } : {}),
          ...(where.length ? { where } : {}),
        }
      },
      payload() {
        return { version: 1, id: this.head.id.trim(), title: this.head.title.trim(), ...compact({ icon: this.head.icon.trim() }), ...(this.joins.length ? { joins: this.joins } : {}), blocks: this.blocks.map((b) => this.block(b)) }
      },

      // --- Geri alma ---
      changed() {
        const moved = this.arrange()
        // Sunucunun kabul etmediği yerleşim geri alınır; önceden süren hata yerleşimden değildir.
        if (moved) this.dragged = !this.refused
        clearTimeout(this.timer)
        // Yerleşim hemen, yazılan metin durulunca çizilir.
        this.timer = setTimeout(
          () => {
            const now = JSON.stringify(this.blocks)
            if (now === this.settled) return
            this.history = [...this.history.slice(-49), this.settled]
            this.settled = now
            this.draw()
          },
          moved ? 0 : 250
        )
      },
      undo() {
        const last = this.history.at(-1)
        if (last === undefined) return
        clearTimeout(this.timer)
        // Son değişiklik henüz geçmişe yazılmadıysa ona dönülür.
        const pending = JSON.stringify(this.blocks) !== this.settled
        this.blocks = JSON.parse(pending ? this.settled : last)
        if (!pending) {
          this.history = this.history.slice(0, -1)
          this.settled = last
        }
        if (!this.node) this.at = ''
        this.draw()
      },

      // --- Tuval ---
      draw() {
        const keys = {}
        const visit = (list, prefix) =>
          list.forEach((b, i) => {
            keys[`${prefix}${i}`] = b.key
            if (b.blocks) visit(b.blocks, `${prefix}${i}.`)
          })
        visit(this.blocks, '')
        this.drawing = keys
        const form = this.$refs.drawing
        form.elements.payload.value = JSON.stringify({ ...this.payload(), id: 'tuval', title: this.head.title.trim() || __('Sayfa') })
        form.requestSubmit()
      },
      /** Denetimden geçmeyen ağaçta son çizim kalır, neden üstte yazar. */
      received(event) {
        const { fetchResponse } = event.detail
        if (fetchResponse.succeeded) {
          // Geri alınan yerleşimin nedeni ekranda kalır.
          if (!this.reverted) this.error = ''
          this.reverted = this.refused = false
          return
        }
        event.preventDefault()
        fetchResponse.responseText.then((text) => {
          this.error = text.slice(0, 300) || __('Tuval çizilemedi.')
          this.refused = true
          if (!this.dragged) return
          this.dragged = false
          this.reverted = true
          this.undo()
        })
      },
      /** Sürükleme sürerken gelen çizim bırakılana kadar bekler; eski blokların dinleyicileri kaldırılır. */
      replacing(event) {
        if (this.carrying) {
          event.preventDefault()
          // Taşımayı yürüten dinleyici, işi bitmeden kaldırılmaz.
          this.carrying.resume = () =>
            setTimeout(() => {
              this.letGo()
              event.detail.resume()
            })
          return
        }
        this.letGo()
      },
      letGo() {
        for (const cell of this.cells()) Sortable.get(cell)?.destroy()
      },
      cells() {
        return this.$refs.canvas ? [...this.$refs.canvas.querySelectorAll('.ax-page__cell')] : []
      },
      drawn() {
        this.dragged = false
        for (const cell of this.cells()) {
          cell.dataset.key = this.drawing[cell.dataset.path] || ''
          // Taşınan, bloğun içeriği değil üstündeki boş seçme düğmesidir; ağır tablo kopyalanmaz.
          Sortable.create(cell, {
            ...CARRY,
            group: { name: 'page', pull: false, put: false },
            draggable: '>.ax-page__pick',
            onStart: () => this.carry(this.nodeOf(cell), cell),
            onEnd: () => {
              const target = this.carrying?.finish()
              if (!target) return
              const { parent, index } = this.place(this.pathOf(cell.dataset.key))
              this.relocate(parent, index, target.path, target.path === parent && target.index > index ? target.index - 1 : target.index)
            },
          })
        }
        this.arrange()
      },
      nodeOf(cell) {
        const { list, index } = this.place(this.pathOf(cell.dataset.key))
        return list[index]
      },
      sortPalette() {
        for (const list of this.$refs.palette.querySelectorAll('[data-group]'))
          Sortable.create(list, {
            ...CARRY,
            group: { name: 'page', pull: false, put: false },
            draggable: '[data-new]:not(:disabled)',
            onStart: (event) => this.carry(this.make(event.item.dataset.new)),
            onEnd: (event) => {
              const target = this.carrying?.finish()
              if (target) this.insert(this.make(event.item.dataset.new), target.path, target.index)
            },
          })
      },
      /** Sürükleme başladı: işaretçi izlenir, bırakılacak yer çizilir. `finish` yeri döner; Escape vazgeçer. */
      carry(node, cell) {
        const line = document.createElement('div')
        line.className = 'ax-designer__line'
        line.hidden = true
        document.body.append(line)
        let [x, y, frame, target, cancelled] = [-1, -1, 0, undefined, false]
        const locate = () => {
          frame = 0
          target = cancelled ? undefined : this.targetAt(x, y, node, cell)
          line.hidden = !target
          if (!target) return
          line.classList.toggle('ax-designer__line--area', target.empty)
          for (const [name, value] of Object.entries(target.line)) line.style[name] = `${value}px`
        }
        // İşaretçi ekran yenilemesinden sık bildirir; karede bir kez hesaplanır.
        const later = () => (frame ||= requestAnimationFrame(locate))
        const move = (event) => {
          ;[x, y] = [event.clientX, event.clientY]
          later()
        }
        const keys = (event) => {
          if (event.key !== 'Escape') return
          cancelled = true
          later()
        }
        document.addEventListener('pointermove', move, true)
        document.addEventListener('scroll', later, true)
        document.addEventListener('keydown', keys, true)
        this.carrying = {
          resume: undefined,
          finish: () => {
            if (frame) {
              cancelAnimationFrame(frame)
              locate()
            }
            document.removeEventListener('pointermove', move, true)
            document.removeEventListener('scroll', later, true)
            document.removeEventListener('keydown', keys, true)
            line.remove()
            const { resume } = this.carrying
            this.carrying = undefined
            resume?.()
            return target
          },
        }
      },
      /** Bloğun bırakılabileceği yer: kendi içi, bugünkü yeri ve derinlik sınırını aşan bölümler dışında. */
      targetAt(x, y, node, cell) {
        const canvas = this.$refs.canvas
        const height = heightOf(node)
        const lists = [...canvas.querySelectorAll('[data-list]')]
          .filter((el) => !cell?.contains(el) && levelOf(el.dataset.list) + height <= this.maxDepth)
          // Sayfanın listesi tuvalin tamamını kaplar: blokların altındaki boşluk sona ekler.
          .map((el) => ({ el, path: el.dataset.list, rect: (el.dataset.list ? el : canvas).getBoundingClientRect() }))
        const list = listUnder(lists, x, y)
        if (!list) return undefined
        const children = [...list.el.children]
        const found = placeIn({ rect: list.el.getBoundingClientRect(), cells: children.map((c) => c.getBoundingClientRect()) }, x, y)
        const own = children.indexOf(cell)
        return own >= 0 && (found.index === own || found.index === own + 1) ? undefined : { ...found, path: list.path }
      },
      /** Tuvaldeki blokları ağacın sırasına dizer; henüz çizilmemiş bloğa yer tutar. Yerleşim değiştiyse true. */
      arrange() {
        const root = this.$refs.canvas?.querySelector('[data-list=""]')
        if (!root) return false
        let moved = false
        const cells = new Map(this.cells().map((c) => [c.dataset.key, c]))
        for (const [k, cell] of cells) {
          if (this.pathOf(k)) continue
          cell.remove()
          moved = true
        }
        const fill = (list, blocks, prefix, columns) => {
          list.dataset.list = prefix
          list.style.setProperty('--ax-page-cols', columns)
          blocks.forEach((b, i) => {
            const cell = cells.get(b.key) || this.holder(b)
            if (list.children[i] !== cell) {
              list.insertBefore(cell, list.children[i] || null)
              moved = true
            }
            const path = `${prefix}${i}`
            cell.dataset.path = path
            cell.style.setProperty('--ax-page-span', Math.min(Number(b.span) || 1, columns))
            cell.querySelector(':scope > .ax-page__pick').dataset.pick = path
            if (b.blocks) fill(cell.querySelector('[data-list]'), b.blocks, `${path}.`, Number(b.columns) || 1)
          })
        }
        fill(root, this.blocks, '', 1)
        this.mark()
        return moved
      },
      /** Sunucu çizene kadar bloğun yerini tutar; bölüm boş listesiyle hemen kullanılabilir. */
      holder(b) {
        const make = (tag, name) => Object.assign(document.createElement(tag), { className: name })
        const cell = make('div', 'ax-page__cell')
        Object.assign(cell.dataset, { key: b.key, type: b.type })
        const pick = make('button', 'ax-page__pick')
        pick.type = 'button'
        pick.setAttribute('aria-label', `${this.nodeLabel(b)} bloğunu seç`)
        cell.append(pick)
        if (b.blocks) {
          const section = make('section', 'ax-page__section')
          const list = make('div', 'ax-page')
          list.dataset.list = ''
          section.append(list)
          cell.append(section)
        } else {
          const pending = make('div', 'ax-page__pending')
          pending.textContent = this.nodeLabel(b)
          cell.append(pending)
        }
        return cell
      },
      pick(event) {
        const cell = event.target.closest('[data-path]')
        this.at = cell ? cell.dataset.path : ''
        this.mark()
      },
      mark() {
        for (const b of this.$refs.canvas.querySelectorAll('[data-pick]')) b.setAttribute('aria-pressed', String(b.dataset.pick === this.at))
      },
      nodeLabel(b) {
if (b.type === 'static') return this.palette[b.block]?.label || b.block
        const like = Object.values(this.items).filter((x) => x.type === b.type)
        return (like.find((x) => (x.given.look || '') === (b.look || '')) || like[0])?.label || b.type
      },
    })
  )
}

