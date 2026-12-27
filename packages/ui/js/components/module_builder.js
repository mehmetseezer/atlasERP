/**
 * Alpine.data('axModuleBuilder') — module builder düzenleyicisi (apps/server pages/builder).
 * Başlangıç durumu kök öğenin data-state özniteliğinden okunur. Denetim sunucudadır: önizleme isteği
 * tanımı komut satırıyla aynı kurallardan geçirir ve değişecek dosyaları döner.
 */
import { __ } from '../lib/i18n.js'
import { accessMethods, accessState } from './module_builder_access.js'
import { checkMethods, checkState } from './module_builder_checks.js'
import { designField, designMethods, designState } from './module_builder_design.js'
import { featureMethods, featureState } from './module_builder_features.js'
import { reportMethods, reportState } from './module_builder_reports.js'
import { fieldRules, ruleMethods } from './module_builder_rules.js'
import { guardState, sharingMethods, sharingState } from './module_builder_sharing.js'
import { withSaving } from './module_builder_save.js'
import { sourceMethods, sourceState } from './module_builder_source.js'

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
const NUMERIC = ['int', ...DECIMAL]
/** Toplam listesinde hesaplanan satır tutarının anahtarı */
const AMOUNT = 'amount'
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
    /** Gizli alanın denetimi ve maskesi */
    format: (input.type === 'secret' && input.format) || 'tckn',
    /** Kayıtlı alanın türü; metin alanı sonradan gizliye çevrilebilir */
    stored: existing ? input.type : '',
    /** Bağlı kayıttan gelen değer: bağlantı alanının anahtarı ve oradaki alan */
    copy: { on: false, field: '', source: '' },
    ...designField(input),
    ...fieldRules(input),
    ...guardState(input, existing),
    backfill: '',
  }
}

/** Boş değerler gönderilmez; tanım dosyasında yalnızca verilenler durur. */
const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== false))

export function registerModuleBuilder(Alpine) {
  Alpine.data('axModuleBuilder', () => withSaving({
    ...accessState(),
    ...accessMethods,
    ...reportState(),
    ...reportMethods,
    ...featureState(),
    ...featureMethods,
    ...ruleMethods,
    ...checkState(),
    ...checkMethods,
    ...sourceState(),
    ...sourceMethods,
    ...sharingState(),
    ...sharingMethods,
    ...designState(),
    ...designMethods,
    kind: 'entity',
    mode: 'create',
    module: '',
    types: [],
    lineTypes: [],
    relations: [],
    head: { id: '', label: '', pluralLabel: '', name: '', plural: '', icon: '', menu: '', description: '', order: '', iconShape: '', iconColor: '' },
    autoName: true,
    autoPlural: true,
    fields: [],
    hasLines: false,
    linesExisting: false,
    linesLabel: '',
    lineFields: [],
    /** quantity ve price satır alanının anahtarıdır; alan adı değişince bağ kopmaz. */
    amount: { on: false, existing: false, label: __('Tutar'), quantity: '', price: '' },
    /** alan anahtarı (ya da AMOUNT) → { label, existing } */
    totals: {},
    hasMachine: false,
    machineExisting: false,
    states: [],
    transitions: [],
    seeds: [],

    init() {
      const s = JSON.parse(this.$root.dataset.state || '{}')
      this.kind = s.kind
      this.mode = s.mode || 'create'
      this.module = s.module || ''
      this.types = s.types || []
      this.lineTypes = s.lineTypes || []
      this.relations = s.relations || []
      if (s.contracts) this.contracts = s.contracts
      this.entities = s.entities || []
      this.head.iconShape = s.iconShape || ''
      this.head.iconColor = s.iconColor || ''
      const d = s.definition
      if (!d) {
        if (this.kind === 'entity') this.fields = [fieldFrom({ label: __('Kod'), name: 'code', type: 'code', required: true }), fieldFrom({ label: __('Ad'), name: 'name', type: 'text', required: true })]
        if (this.kind === 'settings') this.addField(this.fields)
        return
      }
      this.saved = this.mode === 'update' ? d : null
      this.load(d)
      if (s.copied) this.detach()
    },

    /** Tanımı ekrana açar; bütün parçaları kayıtlı sayar. */
    load(d) {
      this.autoName = this.autoPlural = false
      for (const k of ['label', 'pluralLabel', 'name', 'plural', 'icon', 'menu']) this.head[k] = d[k] || ''
      this.fields = d.fields.map((f) => fieldFrom(f, true))
      this.states = (d.states || []).map((x) => ({ key: key(), existing: true, auto: false, id: x.id, label: x.label || x.id, editable: Boolean(x.editable), tone: x.tone || '', aside: Boolean(x.aside) }))
      // Düğmenin tutar ve komut değerleri satır alanlarına da bağlanabilir.
      this.hasLines = this.linesExisting = false
      this.lineFields = []
      this.amount = { on: false, existing: false, label: __('Tutar'), quantity: '', price: '' }
      this.totals = {}
      if (d.lines) this.loadLines(d.lines)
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
        requireLines: Boolean(t.requireLines),
        bulk: Boolean(t.bulk),
        requires: (t.requireFields || []).map((name) => this.fieldKey(name)).filter(Boolean),
        requiring: Boolean(t.requireFields?.length),
        ...this.asksFrom(t),
        ...this.stepFrom(t),
        ...this.conditionsFrom(t),
      }))
      this.hasMachine = this.machineExisting = this.states.length > 0
      if (this.kind === 'entity') {
        this.loadAccess(d)
        this.loadFeatures(d)
        this.loadRules(d)
        this.loadChecks(d)
        this.loadSharing(d)
        this.loadReports(d)
        this.loadDesign(d)
      }
      this.seeds = (d.seeds || []).map((seed) => ({
        key: key(),
        values: Object.fromEntries(this.fields.map((f) => [f.key, seed[f.name] || ''])),
      }))
    },

    loadLines(l) {
      this.hasLines = this.linesExisting = true
      this.linesLabel = l.label || ''
      this.lineFields = l.fields.map((f) => fieldFrom(f, true))
      const keyOf = (name) => this.lineFields.find((f) => f.name === name)?.key || ''
      if (l.amount) this.amount = { on: true, existing: true, label: l.amount.label || __('Tutar'), quantity: keyOf(l.amount.quantity), price: keyOf(l.amount.price) }
      this.totals = Object.fromEntries((l.totals || []).map((t) => [l.amount && t.field === AMOUNT ? AMOUNT : keyOf(t.field), { label: t.label || '', existing: true }]))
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

    reportLabelChanged(r) {
      if (r.auto) r.id = words(r.label).join('-')
    },

    nameFrom: camelName,
    newField: (input) => fieldFrom(input),
    optionValue: (label) => words(label).join('-'),

    // --- Satırlar ---
    addField(list) {
      list.push(fieldFrom({}))
    },
    addOption(f) {
      f.options.push({ key: key(), existing: false, auto: true, value: '', label: '' })
    },
    typesOf(f, types) {
      return f.stored === 'text' ? types.filter((t) => ['text', 'secret'].includes(t.value)) : types
    },
    typeChanged(f) {
      f.default = ''
      f.backfill = ''
      f.textFormat = ''
      f.copy = { on: false, field: '', source: '' }
      Object.assign(f, fieldRules(), guardState(), { more: f.more })
      // Koşul yalnızca seçim listesine ve evet/hayır alanına bakar.
      for (const x of this.fields) if (x.show.by === f.key) this.conditionChanged(x)
      if (f.type === 'select' && !f.options.length) {
        this.addOption(f)
        this.addOption(f)
      }
      if (f.type === 'number') {
        f.required = true
        if (!f.pattern) f.pattern = `${words(this.head.label).join('').slice(0, 3).toUpperCase() || 'NO'}-{YYYY}-{SEQ:5}`
      }
      this.numericLinesChanged()
    },
    /** Kaydı aynı durumda bırakan düğme başka bir iş yapmalıdır: komut çalıştırır ya da alan doldurur. */
    sameState(t) {
      return (t.call.on || t.fills.length > 0) && !t.approval.on
    },
    move(list, index, step) {
      const to = index + step
      if (to < 0 || to >= list.length) return
      list.splice(to, 0, list.splice(index, 1)[0])
    },
    remove(list, index) {
      const [gone] = list.splice(index, 1)
      if (list === this.fields) {
        for (const f of this.fields) if (f.show.by === gone.key) Object.assign(f.show, { on: false, by: '', values: [] })
        for (const t of this.transitions) t.asks = t.asks.filter((a) => a.field !== gone.key)
      }
      if (list === this.lineFields) this.numericLinesChanged()
    },
    hasDetail: (f) => ['select', 'relation', 'number', 'secret'].includes(f.type),
    linesToggled() {
      if (!this.hasLines) {
        for (const t of this.transitions) t.requireLines = false
        return
      }
      if (this.lineFields.length) return
      this.lineFields = [
        fieldFrom({ label: __('Açıklama'), name: 'description', type: 'text', required: true }),
        fieldFrom({ label: __('Miktar'), name: 'qty', type: 'decimal', required: true, default: '1' }),
        fieldFrom({ label: __('Birim fiyat'), name: 'unitPrice', type: 'money', required: true }),
      ]
      this.amount.on = true
      this.amountToggled()
      this.totals = { [AMOUNT]: { label: __('Genel toplam'), existing: false } }
      if (this.transitions.length) this.transitions[0].requireLines = true
    },
    get numericLines() {
      return this.lineFields.filter((f) => NUMERIC.includes(f.type))
    },
    amountToggled() {
      if (!this.amount.on) {
        delete this.totals[AMOUNT]
        return
      }
      const pick = (money, other) => {
        const free = this.numericLines.filter((f) => f.key !== other)
        return (free.find((f) => (f.type === 'money') === money) || free[0])?.key || ''
      }
      this.amount.quantity ||= pick(false, this.amount.price)
      this.amount.price ||= pick(true, this.amount.quantity)
    },
    /** Silinen ya da türü değişen alan tutar hesabında ve toplamlarda kalmaz. */
    numericLinesChanged() {
      const numeric = new Set(this.numericLines.map((f) => f.key))
      for (const k of Object.keys(this.totals)) if (k !== AMOUNT && !numeric.has(k)) delete this.totals[k]
      for (const side of ['quantity', 'price']) if (!numeric.has(this.amount[side])) this.amount[side] = ''
      if (numeric.size < 2) this.amount.on = false
      this.amountToggled()
    },
    get totalChoices() {
      return [
        ...this.numericLines.map((f) => ({ key: f.key, label: f.label || f.name, suggested: __('Toplam {name}', { name: (f.label || f.name).toLocaleLowerCase('tr-TR') }) })),
        ...(this.amount.on ? [{ key: AMOUNT, label: this.amount.label || __('Tutar'), suggested: __('Genel toplam') }] : []),
      ]
    },
    totalToggled(choice, on) {
      if (on) this.totals[choice.key] = { label: choice.suggested, existing: false }
      else delete this.totals[choice.key]
    },
    machineToggled() {
      if (!this.hasMachine || this.states.length) return
      this.states = [
        { key: key(), existing: false, auto: false, id: 'draft', label: __('Taslak'), editable: false, tone: '', aside: false },
        { key: key(), existing: false, auto: false, id: 'done', label: __('Tamamlandı'), editable: false, tone: 'success', aside: false },
      ]
      this.transitions = [
        { key: key(), existing: false, auto: false, id: 'complete', label: __('Tamamla'), from: [this.states[0].key], to: this.states[1].key, group: '', requireLines: this.hasLines, bulk: false, requires: [], requiring: false, ...this.asksFrom(), ...this.stepFrom(), ...this.conditionsFrom() },
      ]
    },
    addState() {
      this.states.push({ key: key(), existing: false, auto: true, id: '', label: '', editable: false, tone: '', aside: false })
    },
    removeState(index) {
      const [gone] = this.states.splice(index, 1)
      for (const t of this.transitions) {
        t.from = t.from.filter((k) => k !== gone.key)
        if (t.to === gone.key) t.to = ''
      }
    },
    addTransition() {
      this.transitions.push({ key: key(), existing: false, auto: true, id: '', label: '', from: [], to: '', group: '', requireLines: false, bulk: false, requires: [], requiring: false, ...this.asksFrom(), ...this.stepFrom(), ...this.conditionsFrom() })
    },
    get seedFields() {
      return this.fields.filter((f) => !['relation', 'number', 'secret'].includes(f.type) && !f.readOnly && this.isOpen(f))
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
        default: f.type === 'number' || (f.type === 'relation' && !this.isUser(f)) ? '' : this.value(f, f.default),
        options: f.type === 'select' ? f.options.map((o) => compact({ value: o.value.trim(), label: o.label.trim() })).map((o) => ({ value: '', ...o })) : undefined,
        target: f.type === 'relation' ? f.target : undefined,
        pattern: f.type === 'number' ? f.pattern.trim() : undefined,
        format: f.type === 'secret' ? f.format : undefined,
        copyFrom: this.copyText(f),
        ...this.designFieldPayload(f),
        ...this.rulesPayload(f),
      })
    },
    linesPayload() {
      const nameOf = (k) => this.lineFields.find((f) => f.key === k)?.name.trim() || ''
      const totals = this.totalChoices
        .filter((c) => this.totals[c.key])
        .map((c) => ({ field: c.key === AMOUNT ? AMOUNT : nameOf(c.key), ...compact({ label: this.totals[c.key].label.trim() }) }))
      return {
        ...compact({ label: this.linesLabel.trim() }),
        fields: this.lineFields.map((f) => ({ name: '', ...this.fieldInput(f) })),
        ...(this.amount.on
          ? { amount: { ...compact({ label: this.amount.label.trim() }), quantity: nameOf(this.amount.quantity), price: nameOf(this.amount.price) } }
          : {}),
        ...(totals.length ? { totals } : {}),
      }
    },
    payload() {
      const h = this.head
      if (this.kind === 'module')
        return compact({ id: h.id.trim(), name: h.label.trim(), description: h.description.trim(), iconShape: h.iconShape, iconColor: h.iconColor, order: String(h.order).trim() })
      // Ad boşsa da gönderilir: eksik anahtar yerine anlaşılır ad hatası dönsün.
      const fields = this.fields.map((f) => ({ name: '', ...this.fieldInput(f) }))
      if (this.kind === 'settings') return { version: 1, ...compact({ label: h.label.trim() }), fields }
      const idOf = (k) => this.states.find((s) => s.key === k)?.id.trim() || ''
      return {
        version: 1,
        name: h.name.trim(),
        ...compact({ plural: h.plural.trim(), label: h.label.trim(), pluralLabel: h.pluralLabel.trim(), icon: h.icon.trim(), menu: h.menu.trim() }),
        fields,
        ...(this.hasLines ? { lines: this.linesPayload() } : {}),
        ...(this.hasMachine
          ? {
              states: this.states.map((s, i) => ({ id: s.id.trim(), ...compact({ label: s.label.trim(), editable: i > 0 && Boolean(s.editable), tone: s.tone, aside: i > 0 && Boolean(s.aside) }) })),
              transitions: this.transitions.map((t) => ({
                id: t.id.trim(),
                ...compact({ label: t.label.trim(), group: t.group.trim(), requireLines: this.hasLines && t.requireLines, bulk: t.bulk }),
                from: t.from.map(idOf),
                to: idOf(t.to),
                ...this.requiresPayload(t),
                ...this.asksPayload(t),
                ...this.stepPayload(t),
                ...this.conditionsPayload(t),
              })),
            }
          : {}),
        ...this.accessPayload(),
        ...this.featuresPayload(),
        ...this.sharingPayload(),
        ...this.reportsPayload(),
        ...this.designPayload(),
        ...this.checksPayload(),
        ...(this.seeds.length && this.canSeed
          ? { seeds: this.seeds.map((s) => compact(Object.fromEntries(this.seedFields.map((f) => [f.name.trim(), this.value(f, s.values[f.key])])))) }
          : {}),
      }
    },
    /** Düğmeden önce dolu olması istenebilen alanlar; evet/hayır her zaman doludur. */
    get requirable() {
      return this.fields.filter((f) => f.name && !f.required && f.type !== 'bool' && !f.show.on && this.isOpen(f))
    },
    requiresPayload(t) {
      const names = this.requirable.filter((f) => t.requiring && t.requires.includes(f.key)).map((f) => f.name.trim())
      return names.length ? { requireFields: names } : {}
    },
    backfill() {
      const added = (list, prefix) => list.filter((f) => !f.existing).map((f) => [prefix + f.name.trim(), this.value(f, f.backfill)])
      return compact(Object.fromEntries([...added(this.fields, ''), ...(this.linesExisting ? added(this.lineFields, 'lines.') : [])]))
    },
  }))
}
