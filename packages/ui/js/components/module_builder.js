/**
 * Alpine.data('axModuleBuilder') — module builder düzenleyicisi (apps/server pages/builder).
 * Başlangıç durumu kök öğenin data-state özniteliğinden okunur. Denetim sunucudadır: önizleme isteği
 * tanımı komut satırıyla aynı kurallardan geçirir ve değişecek dosyaları döner.
 */
import { getCsrfToken } from '../lib/csrf.js'

const ASCII = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' }

/** "Talep Açılış Tarihi" → ['talep', 'acilis', 'tarihi'] */
export function words(label) {
  const list = String(label || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıöşüâîû]/g, (ch) => ASCII[ch])
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  while (list.length && /^[0-9]/.test(list[0])) list.shift()
  return list
}

export const camelName = (label) =>
  words(label)
    .map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w))
    .join('')

const DECIMAL = ['decimal', 'money']
let counter = 0
const key = () => `k${++counter}`

function fieldFrom(input, existing = false) {
  return {
    key: key(),
    existing,
    auto: !existing,
    label: input.label || '',
    name: input.name || '',
    type: input.type || 'text',
    required: Boolean(input.required) || input.type === 'number',
    default: input.default || '',
    options: (input.options || []).map((o) => ({ key: key(), existing, value: o.value, label: o.label || o.value, auto: false })),
    target: input.target || '',
    pattern: input.pattern || '',
    backfill: '',
  }
}

/** Boş değerler gönderilmez; tanım dosyasında yalnızca verilenler durur. */
const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== false))

export function registerModuleBuilder(Alpine) {
  Alpine.data('axModuleBuilder', () => ({
    kind: 'entity',
    mode: 'create',
    module: '',
    types: [],
    relations: [],
    head: { id: '', label: '', pluralLabel: '', name: '', plural: '', icon: '', description: '', order: '' },
    autoName: true,
    autoPlural: true,
    fields: [],
    hasMachine: false,
    machineExisting: false,
    states: [],
    transitions: [],
    seeds: [],
    busy: false,
    error: '',
    previewOpen: false,
    files: [],
    digest: '',
    selected: 0,
    allowConflicts: false,

    init() {
      const s = JSON.parse(this.$root.dataset.state || '{}')
      this.kind = s.kind
      this.mode = s.mode || 'create'
      this.module = s.module || ''
      this.types = s.types || []
      this.relations = s.relations || []
      const d = s.definition
      if (!d) {
        if (this.kind === 'entity') this.fields = [fieldFrom({ label: 'Kod', name: 'code', type: 'code', required: true }), fieldFrom({ label: 'Ad', name: 'name', type: 'text', required: true })]
        if (this.kind === 'settings') this.addField()
        return
      }
      this.autoName = this.autoPlural = false
      for (const k of ['label', 'pluralLabel', 'name', 'plural', 'icon']) this.head[k] = d[k] || ''
      this.fields = d.fields.map((f) => fieldFrom(f, true))
      this.states = (d.states || []).map((x) => ({ key: key(), existing: true, auto: false, id: x.id, label: x.label || x.id }))
      const stateKey = (id) => this.states.find((x) => x.id === id)?.key || ''
      this.transitions = (d.transitions || []).map((t) => ({
        key: key(),
        existing: true,
        auto: false,
        id: t.id,
        label: t.label || t.id,
        from: t.from.map(stateKey),
        to: stateKey(t.to),
        group: t.group || '',
      }))
      this.hasMachine = this.machineExisting = this.states.length > 0
      this.seeds = (d.seeds || []).map((seed) => ({
        key: key(),
        values: Object.fromEntries(this.fields.map((f) => [f.key, seed[f.name] || ''])),
      }))
    },

    // --- Adlar: etiketten türetilir, elle değiştirilince bırakılır ---
    headLabelChanged() {
      if (this.autoName) this.head.name = words(this.head.label).join('-')
    },
    pluralLabelChanged() {
      if (this.autoPlural) this.head.plural = words(this.head.pluralLabel).join('-')
    },
    moduleNameChanged() {
      if (this.autoName) this.head.id = words(this.head.label).join('')
    },
    fieldLabelChanged(f) {
      if (f.auto) f.name = camelName(f.label)
    },
    optionLabelChanged(o) {
      if (o.auto) o.value = words(o.label).join('-')
    },
    stateLabelChanged(s) {
      if (s.auto) s.id = words(s.label).join('_')
    },
    transitionLabelChanged(t) {
      if (t.auto) t.id = words(t.label).join('-')
    },

    // --- Satırlar ---
    addField() {
      this.fields.push(fieldFrom({}))
    },
    addOption(f) {
      f.options.push({ key: key(), existing: false, auto: true, value: '', label: '' })
    },
    typeChanged(f) {
      f.default = ''
      f.backfill = ''
      if (f.type === 'select' && !f.options.length) {
        this.addOption(f)
        this.addOption(f)
      }
      if (f.type === 'number') {
        f.required = true
        if (!f.pattern) f.pattern = `${words(this.head.label).join('').slice(0, 3).toUpperCase() || 'NO'}-{YYYY}-{SEQ:5}`
      }
    },
    move(list, index, step) {
      const to = index + step
      if (to < 0 || to >= list.length) return
      list.splice(to, 0, list.splice(index, 1)[0])
    },
    remove(list, index) {
      list.splice(index, 1)
    },
    hasDetail: (f) => ['select', 'relation', 'number'].includes(f.type),
    machineToggled() {
      if (!this.hasMachine || this.states.length) return
      this.states = [
        { key: key(), existing: false, auto: false, id: 'draft', label: 'Taslak' },
        { key: key(), existing: false, auto: false, id: 'done', label: 'Tamamlandı' },
      ]
      this.transitions = [
        { key: key(), existing: false, auto: false, id: 'complete', label: 'Tamamla', from: [this.states[0].key], to: this.states[1].key, group: '' },
      ]
    },
    addState() {
      this.states.push({ key: key(), existing: false, auto: true, id: '', label: '' })
    },
    removeState(index) {
      const [gone] = this.states.splice(index, 1)
      for (const t of this.transitions) {
        t.from = t.from.filter((k) => k !== gone.key)
        if (t.to === gone.key) t.to = ''
      }
    },
    addTransition() {
      this.transitions.push({ key: key(), existing: false, auto: true, id: '', label: '', from: [], to: '', group: '' })
    },
    get seedFields() {
      return this.fields.filter((f) => !['relation', 'number'].includes(f.type))
    },
    get canSeed() {
      return this.fields.some((f) => f.type === 'code' && f.required)
    },
    addSeed() {
      this.seeds.push({ key: key(), values: Object.fromEntries(this.seedFields.map((f) => [f.key, f.default === 'today' ? '' : f.default])) })
    },
    sample(pattern) {
      const now = new Date()
      return pattern
        .replace('{YYYY}', String(now.getFullYear()))
        .replace('{YY}', String(now.getFullYear()).slice(2))
        .replace('{MM}', String(now.getMonth() + 1).padStart(2, '0'))
        .replace(/\{SEQ(?::(\d))?\}/, (_m, n) => '1'.padStart(Number(n || 1), '0'))
    },

    // --- Tanım ---
    value(f, raw) {
      const v = String(raw ?? '').trim()
      return DECIMAL.includes(f.type) ? v.replace(',', '.') : v
    },
    fieldInput(f) {
      return compact({
        name: f.name.trim(),
        type: f.type,
        required: f.required && f.type !== 'number',
        label: f.label.trim(),
        default: ['relation', 'number'].includes(f.type) ? '' : this.value(f, f.default),
        options: f.type === 'select' ? f.options.map((o) => compact({ value: o.value.trim(), label: o.label.trim() })).map((o) => ({ value: '', ...o })) : undefined,
        target: f.type === 'relation' ? f.target : undefined,
        pattern: f.type === 'number' ? f.pattern.trim() : undefined,
      })
    },
    payload() {
      const h = this.head
      if (this.kind === 'module')
        return compact({ id: h.id.trim(), name: h.label.trim(), description: h.description.trim(), icon: h.icon.trim(), order: String(h.order).trim() })
      // Ad boşsa da gönderilir: eksik anahtar yerine anlaşılır ad hatası dönsün.
      const fields = this.fields.map((f) => ({ name: '', ...this.fieldInput(f) }))
      if (this.kind === 'settings') return { version: 1, ...compact({ label: h.label.trim() }), fields }
      const idOf = (k) => this.states.find((s) => s.key === k)?.id.trim() || ''
      return {
        version: 1,
        name: h.name.trim(),
        ...compact({ plural: h.plural.trim(), label: h.label.trim(), pluralLabel: h.pluralLabel.trim(), icon: h.icon.trim() }),
        fields,
        ...(this.hasMachine
          ? {
              states: this.states.map((s) => ({ id: s.id.trim(), ...compact({ label: s.label.trim() }) })),
              transitions: this.transitions.map((t) => ({
                id: t.id.trim(),
                ...compact({ label: t.label.trim(), group: t.group.trim() }),
                from: t.from.map(idOf),
                to: idOf(t.to),
              })),
            }
          : {}),
        ...(this.seeds.length && this.canSeed
          ? { seeds: this.seeds.map((s) => compact(Object.fromEntries(this.seedFields.map((f) => [f.name.trim(), this.value(f, s.values[f.key])])))) }
          : {}),
      }
    },
    backfill() {
      return compact(
        Object.fromEntries(this.fields.filter((f) => !f.existing).map((f) => [f.name.trim(), this.value(f, f.backfill)]))
      )
    },

    // --- Önizleme ve kaydetme ---
    async send(action, extra = {}) {
      this.busy = true
      this.error = ''
      try {
        const response = await fetch(`/_dev/builder/${action}`, {
          method: 'POST',
          headers: { Accept: 'application/json' },
          body: new URLSearchParams({
            _csrf: getCsrfToken(),
            kind: this.kind,
            module: this.module,
            mode: this.mode,
            payload: JSON.stringify(this.payload()),
            backfill: JSON.stringify(this.backfill()),
            ...extra,
          }),
        })
        const body = await response.json().catch(() => ({}))
        if (response.ok) return body
        this.error = body.error?.message || `İstek başarısız (${response.status}).`
      } catch {
        this.error = 'Sunucuya ulaşılamadı.'
      } finally {
        this.busy = false
      }
      return undefined
    },
    async preview() {
      const result = await this.send('preview')
      if (!result) {
        this.previewOpen = false
        this.$nextTick(() => this.$refs.error?.scrollIntoView({ block: 'center' }))
        return
      }
      this.files = result.files
      this.digest = result.digest
      this.selected = Math.max(0, result.files.findIndex((f) => f.conflicts))
      this.allowConflicts = false
      this.previewOpen = true
    },
    async apply() {
      const result = await this.send('apply', { digest: this.digest, ...(this.allowConflicts ? { allowConflicts: '1' } : {}) })
      if (result) window.location.assign(result.redirect)
    },
    get conflicts() {
      return this.files.filter((f) => f.conflicts).length
    },
    get current() {
      return this.files[this.selected]
    },
  }))
}
