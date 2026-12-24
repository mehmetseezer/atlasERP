/**
 * Alpine.data('axPageBuilder') — sayfa tasarımı (apps/server pages/builder/page, Mimari Kitapçık 14.4).
 * Sayfa ağacı buradadır; tuvali her değişiklikte sunucu gerçek Edge partial'larıyla çizer ve Turbo Frame'e koyar.
 * Tuvaldeki listelerin yolu (data-list: "", "0.", "0.2.") ağaçtaki yeri gösterir; sürükleme ağacı değiştirir, çizim
 * yine sunucudan gelir. Klavyeyle: paletteki düğme ekler, bloktaki düğme seçer, panelden taşınır ve silinir.
 */
import Sortable from 'sortablejs'
import { words } from './module_builder.js'
import { withSaving } from './module_builder_save.js'

const DATA = ['stat-card', 'data-table', 'chart', 'form-field']
const DEFAULTS = {
  'alert': { variant: 'info', message: 'Açıklama' },
  'badge': { text: 'Etiket', variant: 'info' },
  'button': { text: 'Düğme', variant: 'secondary', href: '/' },
  'empty-state': { title: 'Başlık' },
}
/** Boş değerler tanıma yazılmaz. */
const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null))
let counter = 0
const key = () => `p${++counter}`

export function registerPageBuilder(Alpine) {
  Alpine.data('axPageBuilder', () =>
    withSaving({
      kind: 'page',
      mode: 'create',
      module: '',
      head: { id: '', title: '', icon: '' },
      autoId: true,
      blocks: [],
      sources: [],
      palette: {},
      /** Seçili bloğun ağaçtaki yolu */
      at: '',
      history: [],
      settled: '',
      timer: undefined,

      init() {
        const s = JSON.parse(this.$root.dataset.state || '{}')
        this.mode = s.mode || 'create'
        this.module = s.module || ''
        this.sources = s.sources || []
        this.palette = s.palette || {}
        const p = s.page
        if (p) {
          this.autoId = false
          this.head = { id: p.id, title: p.title, icon: p.icon || '' }
        }
        this.blocks = p ? p.blocks.map((b) => this.open(b)) : [this.create('section', { columns: 4 }), this.create('section', { columns: 2 })]
        this.settled = JSON.stringify(this.blocks)
        if (!this.$refs.canvas) return
        this.$refs.canvas.addEventListener('turbo:frame-load', () => this.drawn())
        this.$root.addEventListener('turbo:before-fetch-response', (event) => this.received(event))
        this.sortPalette()
        this.$watch('blocks', () => this.changed())
        this.draw()
      },

      // --- Ağaç ---
      /** Dosyadaki bloğu panelin düzenlediği biçime açar. */
      open(b) {
        const node = this.create(b.type, b)
        if (b.type === 'section') node.blocks = b.blocks.map((x) => this.open(x))
        if (b.sort) Object.assign(node, { sort: b.sort.replace(/^-/, ''), descending: b.sort.startsWith('-') })
        if (b.where) node.where = b.where.map((c) => ({ key: key(), field: c.field, is: c.is, values: [...(c.values || [])] }))
        if (b.type === 'static') node.props = { ...b.props }
        return node
      },
      create(type, given = {}) {
        const base = { key: key(), type, span: 1 }
        if (type === 'section') return { ...base, title: '', columns: 1, ...given, blocks: [] }
        if (!DATA.includes(type) && type !== 'static') return { ...base, type: 'static', block: type, props: { ...DEFAULTS[type] } }
        if (type === 'static') return { ...base, ...given, props: {} }
        const node = { ...base, source: this.sources[0]?.id || '', title: '', where: [], ...(given.source ? {} : this.fresh(type, this.sources[0]?.id)) }
        const shape = { 'stat-card': { measure: '', icon: '', color: '' }, 'data-table': { columns: [], sort: '', descending: false, limit: 10 }, 'chart': { group: '', measure: '', limit: 12 }, 'form-field': { field: '', label: '' } }[type]
        return { ...shape, ...node, ...given, where: [] }
      },
      /** Kaynağa göre ilk seçimler */
      fresh(type, source) {
        const fields = this.fieldsOf(source)
        const first = (kinds) => (fields.find((f) => kinds.includes(f.kind)) || fields[0])?.name || ''
        if (type === 'data-table') return { columns: fields.slice(0, 4).map((f) => f.name), sort: '', descending: false }
        if (type === 'chart') return { group: first(['enum', 'ref', 'bool', 'date']), measure: '' }
        if (type === 'form-field') return { field: first(['enum', 'ref', 'bool', 'date']) }
        return { measure: '' }
      },
      fieldsOf(source, kinds) {
        const fields = this.sources.find((s) => s.id === source)?.fields || []
        return kinds ? fields.filter((f) => kinds.includes(f.kind)) : fields
      },
      sourceChanged() {
        Object.assign(this.node, this.fresh(this.node.type, this.node.source), this.node.where ? { where: [] } : {})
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
      add(type) {
        // Seçili bölümün içine, seçili bloğun arkasına, seçim yoksa sayfanın sonuna eklenir.
        const node = this.create(type)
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
              ? [{ value: `${prefix}${i}.`, label: `${name}${b.title || `Bölüm ${i + 1}`}` }, ...visit(b.blocks, `${prefix}${i}.`, `${name}${b.title || `Bölüm ${i + 1}`} / `)]
              : []
          )
        return [{ value: '', label: 'Sayfa' }, ...visit(this.blocks, '', '')]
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
        this.insert(this.open(this.block(list[index])), parent, index + 1)
      },
      drop() {
        const { list, index } = this.place(this.at)
        list.splice(index, 1)
        this.at = ''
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
        const kind = this.fieldOf(name)?.kind
        return [
          ...(['enum', 'bool', 'text'].includes(kind) ? [{ value: 'in', label: 'eşittir' }, { value: 'not-in', label: 'eşit değildir' }] : []),
          ...(kind === 'date' ? [{ value: 'past', label: 'bugünden önce' }, { value: 'month', label: 'bu ay' }] : []),
          { value: 'filled', label: 'dolu' },
          { value: 'empty', label: 'boş' },
        ]
      },
      conditionChanged(c) {
        c.values = []
        if (!this.conditionsOf(c.field).some((x) => x.value === c.is)) c.is = this.conditionsOf(c.field)[0].value
      },
      valuesOf(name) {
        const f = this.fieldOf(name)
        if (f?.kind === 'bool') return [{ value: 'true', label: 'Evet' }, { value: 'false', label: 'Hayır' }]
        return Object.entries(f?.options || {}).map(([value, label]) => ({ value, label }))
      },
      toggleColumn(name, on) {
        this.node.columns = on ? [...this.node.columns, name] : this.node.columns.filter((x) => x !== name)
      },

      // --- Tanım ---
      block(b) {
        const base = { type: b.type, ...(Number(b.span) > 1 ? { span: Number(b.span) } : {}) }
        if (b.type === 'section') return { ...base, ...compact({ title: b.title.trim() }), columns: Number(b.columns), blocks: b.blocks.map((x) => this.block(x)) }
        if (b.type === 'static') return { ...base, block: b.block, props: compact(b.props) }
        if (b.type === 'form-field') return { ...base, source: b.source, field: b.field, ...compact({ label: b.label.trim() }) }
        const where = b.where
          .map((c) => ({ field: c.field, is: c.is, ...(['in', 'not-in'].includes(c.is) ? { values: c.values.filter(Boolean) } : {}) }))
          // Değeri henüz seçilmemiş koşul yazılmaz.
          .filter((c) => !c.values || c.values.length)
        return {
          ...base,
          source: b.source,
          ...compact({ title: b.title.trim() }),
          ...(b.type === 'data-table' ? { columns: [...b.columns], ...compact({ sort: b.sort && `${b.descending ? '-' : ''}${b.sort}` }) } : {}),
          ...(b.type === 'chart' ? { group: b.group } : {}),
          ...compact({ measure: b.measure, icon: b.icon, color: b.color }),
          ...(b.limit ? { limit: Number(b.limit) } : {}),
          ...(where.length ? { where } : {}),
        }
      },
      payload() {
        return { version: 1, id: this.head.id.trim(), title: this.head.title.trim(), ...compact({ icon: this.head.icon.trim() }), blocks: this.blocks.map((b) => this.block(b)) }
      },

      // --- Geri alma ---
      changed() {
        clearTimeout(this.timer)
        this.timer = setTimeout(() => {
          const now = JSON.stringify(this.blocks)
          if (now === this.settled) return
          this.history = [...this.history.slice(-49), this.settled]
          this.settled = now
          this.draw()
        }, 250)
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
        const form = this.$refs.drawing
        form.elements.payload.value = JSON.stringify({ ...this.payload(), id: 'tuval', title: this.head.title.trim() || 'Sayfa' })
        form.requestSubmit()
      },
      /** Denetimden geçmeyen ağaçta son çizim kalır, neden üstte yazar. */
      received(event) {
        const { fetchResponse } = event.detail
        if (fetchResponse.succeeded) {
          this.error = ''
          return
        }
        event.preventDefault()
        fetchResponse.responseText.then((text) => {
          this.error = text.slice(0, 300) || 'Tuval çizilemedi.'
          if (this.dragged) this.undo()
          this.dragged = false
        })
      },
      drawn() {
        this.dragged = false
        this.mark()
        for (const list of this.$refs.canvas.querySelectorAll('[data-list]'))
          Sortable.create(list, {
            group: 'page',
            draggable: '.ax-page__cell',
            animation: 120,
            forceFallback: true,
            fallbackTolerance: 4,
            // İç içe listede bölümün ortası içine, kenarı yanına bırakır.
            swapThreshold: 0.6,
            emptyInsertThreshold: 12,
            onEnd: (event) => this.moved(event),
          })
      },
      sortPalette() {
        Sortable.create(this.$refs.palette, {
          group: { name: 'page', pull: 'clone', put: false },
          sort: false,
          draggable: '[data-new]:not(:disabled)',
          forceFallback: true,
          fallbackTolerance: 4,
          onEnd: (event) => {
            if (event.to === this.$refs.palette) return
            const index = event.newDraggableIndex
            event.item.remove()
            this.dragged = true
            this.insert(this.create(event.item.dataset.new), event.to.dataset.list, this.dropIndex(event.to, index))
          },
        })
      },
      dropIndex(list, index) {
        return Math.min(index ?? 0, this.listAt(list.dataset.list).length)
      },
      moved(event) {
        const [from, to] = [event.from.dataset.list, event.to.dataset.list]
        if (from === to && event.oldDraggableIndex === event.newDraggableIndex) return
        this.dragged = true
        this.relocate(from, event.oldDraggableIndex, to, event.newDraggableIndex)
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
        return { 'section': 'Bölüm', 'stat-card': 'Kutucuk', 'data-table': 'Tablo', 'chart': 'Grafik', 'form-field': 'Süzgeç alanı' }[b.type] || this.palette[b.block]?.label || b.block
      },
    })
  )
}

