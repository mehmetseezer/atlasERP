/**
 * Module builder düzenleyicisinin modüller arası erişim bölümü: düğmenin onayı ve komutu, bağlı bilgiler,
 * olay dinleyicileri, paneller. axModuleBuilder'a katılır; alan ve düğmelere anahtarla bağlanır, ad
 * değişince bağ kopmaz. Sözleşmeler (komut, olay, panel yuvası) sunucudan `contracts` olarak gelir.
 *
 * Değer: { source, text }. source: '' (boş), 'const' (sabit, text), 'path:<yol>' (olayın alanı), 'field:<anahtar>',
 * 'line:<anahtar>' ya da 'name:<ad>' (id, today, line.amount gibi alan olmayan değerler).
 */
import { __ } from '../lib/i18n.js'
let counter = 0
const key = () => `x${++counter}`
const words = (s) => String(s || '').split('.')
export const PENDING = 'pending_approval'

const KIND = { bool: 'boolean', int: 'number', select: 'enum' }
const kindOf = (type) => KIND[type] || 'string'
/** Değerin türü girdiye uyuyor mu; seçenekler ve zorunluluk sunucuda denetlenir. */
const fits = (from, to) => from === to || (to === 'string' && from !== 'boolean')

const emptyValue = () => ({ source: '', text: '' })
const constant = (text) => ({ source: 'const', text })

export const accessState = () => ({
  contracts: { commands: [], events: [], slots: [] },
  lookups: [],
  listens: [],
  panelSlot: false,
  panelSlotExisting: false,
  panels: [],
})

export const accessMethods = {
  // --- Sözleşmeler ---
  contract(kind, name) {
    return this.contracts[kind].find((x) => x.name === name)
  },
  inputsOf(kind, name) {
    // Satırsız kayıtta satır listesinin kaynağı yoktur; liste boş gönderilir.
    return (this.contract(kind, name)?.inputs || []).filter((leaf) => this.hasLines || !leaf.path.includes('[].'))
  },
  contractLabel(x) {
    const name = x.label || x.name
    return x.blocked ? __('{name} (kullanılamaz)', { name }) : name
  },
  /** Tek değerli liste birden çok değer alır; seçim kutusu yerine metin girilir. */
  leafOptions(leaf) {
    return leaf.path.endsWith('[]') ? [] : leaf.values || []
  },
  leafLabel(leaf) {
    return leaf.path + (leaf.required ? ' *' : '')
  },

  // --- Değer kaynakları ---
  /** Komut girdisine verilebilecek kayıt ve satır değerleri */
  callSources(leaf) {
    const inList = leaf.path.includes('[]')
    const pick = (list, prefix, title) =>
      list.filter((f) => f.name && f.type !== 'secret' && fits(kindOf(f.type), leaf.kind)).map((f) => ({ value: `${prefix}:${f.key}`, label: `${title}: ${f.label || f.name}` }))
    const text = leaf.kind === 'string'
    const extra = (list) => (text ? list.map(([name, label]) => ({ value: `name:${name}`, label })) : [])
    return [
      ...(inList && this.hasLines ? [...pick(this.lineFields, 'line', __('Satır')), ...extra([...(this.amount.on ? [['line.amount', __('Satır: {label}', { label: this.amount.label || __('Tutar') })]] : []), ['line.id', __('Satır: kimliği')]])] : []),
      ...pick(this.fields.filter(this.isOpen), 'field', __('Kayıt')),
      ...(this.hasLines ? extra(this.totalChoices.filter((c) => this.totals[c.key]).map((c) => [this.totalName(c.key), __('Kayıt: {label}', { label: this.totals[c.key].label || c.label })])) : []),
      ...extra([['today', __('Bugün')], ['id', __('Kayıt: kimliği')]]),
    ]
  },
  /** Alana yazılabilecek olay değerleri */
  eventSources(l, fieldKey) {
    const f = this.fields.find((x) => x.key === fieldKey)
    return this.inputsOf('events', l.event)
      .filter((leaf) => !f || fits(leaf.kind, kindOf(f.type)))
      .map((leaf) => ({ value: `path:${leaf.path}`, label: leaf.path }))
  },
  /** Belge toplamının kayıttaki adı: amountTotal */
  totalName(k) {
    const name = k === 'amount' ? 'amount' : this.lineFields.find((f) => f.key === k)?.name || ''
    return `${name}Total`
  },
  valueFrom(raw, event = false) {
    if (raw === undefined) return emptyValue()
    if (!raw.startsWith('$')) return constant(raw)
    const name = raw.slice(1)
    if (event) return { source: `path:${name}`, text: '' }
    const line = name.startsWith('line.') && this.lineFields.find((f) => f.name === name.slice(5))
    const field = line || this.fields.find((f) => f.name === name)
    return { source: field ? `${line ? 'line' : 'field'}:${field.key}` : `name:${name}`, text: '' }
  },
  valueText(v) {
    if (v.source === 'const') return v.text.trim()
    const [kind, ...rest] = v.source.split(':')
    const id = rest.join(':')
    if (kind === 'path' || kind === 'name') return `$${id}`
    const name = (kind === 'line' ? this.lineFields : this.fields).find((f) => f.key === id)?.name.trim()
    return name ? `$${kind === 'line' ? 'line.' : ''}${name}` : ''
  },
  fieldName(k) {
    return this.fields.find((f) => f.key === k)?.name.trim() || ''
  },
  fieldKey(name) {
    return this.fields.find((f) => f.name === name)?.key || ''
  },

  // --- Düğmenin onayı ve komutu ---
  stepFrom(t = {}) {
    const total = this.totalChoices.find((c) => this.totals[c.key] && this.totalName(c.key) === t.approval?.amount)
    return {
      approval: {
        on: Boolean(t.approval),
        existing: Boolean(t.approval),
        amount: total ? `total:${total.key}` : this.fieldKey(t.approval?.amount),
        currency: t.approval?.currency || 'TRY',
      },
      call: {
        on: Boolean(t.call),
        command: t.call?.command || '',
        values: Object.fromEntries(Object.entries(t.call?.input || {}).map(([path, raw]) => [path, this.valueFrom(raw)])),
        result: this.fieldKey(t.call?.result),
        once: Boolean(t.call?.once),
      },
    }
  },
  amountChoices() {
    return [
      ...(this.hasLines ? this.totalChoices.filter((c) => this.totals[c.key] && (c.key === 'amount' || this.lineFields.find((f) => f.key === c.key)?.type === 'money')).map((c) => ({ value: `total:${c.key}`, label: this.totals[c.key].label || c.label })) : []),
      ...this.fields.filter((f) => f.type === 'money' && this.isOpen(f)).map((f) => ({ value: f.key, label: f.label || f.name })),
    ]
  },
  /** Onay bekleme durumu ilk onaylı düğmeyle eklenir, son onaylı düğmeyle kalkar. */
  approvalToggled(t) {
    const at = this.states.findIndex((s) => s.id === PENDING)
    if (t.approval.on) {
      t.approval.amount ||= this.amountChoices()[0]?.value || ''
      if (at < 0) this.states.splice(this.states.findIndex((s) => s.key === t.from[0]) + 1 || 1, 0, { key: key(), existing: false, auto: false, id: PENDING, label: __('Onay bekliyor') })
    } else if (at >= 0 && !this.states[at].existing && !this.transitions.some((x) => x.approval.on)) this.removeState(at)
  },
  commandChanged(t) {
    t.call.result = ''
    t.call.values = Object.fromEntries(
      this.inputsOf('commands', t.call.command)
        .filter((leaf) => leaf.required)
        .map((leaf) => [leaf.path, this.suggest(leaf)])
    )
  },
  /** Aynı adlı alan varsa eşleşme hazır gelir. */
  suggest(leaf) {
    const inList = leaf.path.includes('[]')
    const name = words(leaf.path.replace('[]', '')).at(-1)
    const field = (inList ? this.lineFields : this.fields).find((f) => f.name === name && f.type !== 'secret' && this.isOpen(f) && fits(kindOf(f.type), leaf.kind))
    return field ? { source: `${inList ? 'line' : 'field'}:${field.key}`, text: '' } : emptyValue()
  },
  /** Satırsız kayıt, satırlı belge açan komutu çağırıyor */
  sendsEmptyLines(t) {
    return !this.hasLines && (this.contract('commands', t.call.command)?.inputs || []).some((leaf) => leaf.required && leaf.path.includes('[].'))
  },
  mappedInputs(t) {
    return this.inputsOf('commands', t.call.command).filter((leaf) => leaf.path in t.call.values)
  },
  freeInputs(t) {
    return this.inputsOf('commands', t.call.command).filter((leaf) => !(leaf.path in t.call.values))
  },
  addInput(t, path) {
    const leaf = this.inputsOf('commands', t.call.command).find((x) => x.path === path)
    if (leaf) t.call.values[path] = this.suggest(leaf)
  },
  removeInput(t, path) {
    delete t.call.values[path]
  },
  resultFields() {
    return this.fields.filter((f) => ['text', 'relation'].includes(f.type) && !f.required)
  },
  stepPayload(t) {
    const { approval, call } = t
    const total = approval.amount.startsWith('total:')
    const amount = total ? this.totalName(approval.amount.slice(6)) : this.fieldName(approval.amount)
    const input = Object.entries(call.values).filter(([path]) => this.hasLines || !path.includes('[].')).map(([path, v]) => [path, this.valueText(v)])
    return {
      ...(approval.on ? { approval: { ...(amount ? { amount, currency: approval.currency.trim().toUpperCase() } : {}) } } : {}),
      ...(call.on
        ? { call: { command: call.command, input: Object.fromEntries(input.filter(([, v]) => v !== '')), ...(call.result ? { result: this.fieldName(call.result), ...(call.once ? { once: true } : {}) } : {}) } }
        : {}),
    }
  },

  // --- Bağlı bilgiler ---
  linkFields() {
    return this.fields.filter((f) => f.type === 'relation' && this.readable(f.key).length)
  },
  readable(fieldKey) {
    const f = this.fields.find((x) => x.key === fieldKey)
    return (f && this.relations.find((r) => r.target === f.target)?.fields) || []
  },
  /** Bağlı kaydın alanının ekrandaki adı */
  readableLabel(fieldKey, name) {
    const f = this.fields.find((x) => x.key === fieldKey)
    return (f && this.relations.find((r) => r.target === f.target)?.names?.[name]) || name
  },
  addLookup() {
    this.lookups.push({ key: key(), field: this.linkFields()[0]?.key || '', source: '', label: '' })
  },

  // --- Olaylar ---
  addListen() {
    this.listens.push({ key: key(), auto: true, id: '', event: '', action: 'update', when: [], path: '', field: '', set: [], transition: '' })
  },
  eventChanged(l) {
    if (l.auto) l.id = words(l.event)[1] || ''
    l.when = []
    l.set = []
    l.path = ''
  },
  addWhen(l) {
    l.when.push({ key: key(), path: '', equals: '' })
  },
  addSet(l) {
    l.set.push({ key: key(), field: '', value: emptyValue() })
  },
  leafValues(kind, name, path) {
    return this.inputsOf(kind, name).find((x) => x.path === path)?.values || []
  },
  settableFields(l) {
    return this.fields.filter((f) => !['number', 'secret'].includes(f.type) && (f.type !== 'code' || l.action === 'create'))
  },
  matchFields() {
    return this.fields.filter((f) => ['text', 'code', 'number', 'relation'].includes(f.type))
  },
  matchPaths(l) {
    return this.inputsOf('events', l.event).filter((x) => x.kind === 'string')
  },

  // --- Paneller ---
  addPanel() {
    this.panels.push({ key: key(), slot: '', input: '', field: '', title: '' })
  },
  slotChanged(p) {
    const inputs = this.inputsOf('slots', p.slot)
    p.input = (inputs.find((x) => x.path.endsWith('Id')) || inputs[0])?.path || ''
    p.field = this.fieldKey(p.input)
  },
  panelFields() {
    return this.fields.filter((f) => ['text', 'code', 'relation'].includes(f.type))
  },

  // --- Tanım ---
  loadAccess(d) {
    this.lookups = (d.lookups || []).map((l) => ({ key: key(), field: this.fieldKey(l.field), source: l.source, label: l.label || '' }))
    this.listens = (d.listens || []).map((l) => ({
      key: key(),
      auto: false,
      id: l.id,
      event: l.event,
      action: l.action,
      when: (l.when || []).map((w) => ({ key: key(), ...w })),
      path: l.match?.path || '',
      field: l.match?.field === 'id' ? 'id' : this.fieldKey(l.match?.field),
      set: Object.entries(l.set || {}).map(([name, raw]) => ({ key: key(), field: this.fieldKey(name), value: this.valueFrom(raw, true) })),
      transition: this.transitions.find((t) => t.id === l.transition)?.key || '',
    }))
    this.panelSlot = this.panelSlotExisting = Boolean(d.panelSlot)
    this.panels = (d.panels || []).map((p) => ({ key: key(), slot: p.slot, input: p.input, field: this.fieldKey(p.field), title: p.title || '' }))
  },
  listenPayload(l) {
    const update = l.action === 'update'
    const set = l.set.filter((s) => s.field && s.value.source).map((s) => [this.fieldName(s.field), this.valueText(s.value)])
    const step = update && this.hasMachine && this.transitions.find((t) => t.key === l.transition)
    return {
      id: l.id.trim(),
      event: l.event,
      action: l.action,
      ...(l.when.length ? { when: l.when.map(({ path, equals }) => ({ path, equals: equals.trim() })) } : {}),
      ...(update ? { match: { path: l.path, field: l.field === 'id' ? 'id' : this.fieldName(l.field) } } : {}),
      ...(set.length ? { set: Object.fromEntries(set) } : {}),
      ...(step ? { transition: step.id.trim() } : {}),
    }
  },
  accessPayload() {
    const titled = (o, name, text) => (text.trim() ? { ...o, [name]: text.trim() } : o)
    return {
      ...(this.lookups.length ? { lookups: this.lookups.map((l) => titled({ field: this.fieldName(l.field), source: l.source }, 'label', l.label)) } : {}),
      ...(this.listens.length ? { listens: this.listens.map((l) => this.listenPayload(l)) } : {}),
      ...(this.panelSlot ? { panelSlot: true } : {}),
      ...(this.panels.length ? { panels: this.panels.map((p) => titled({ slot: p.slot, input: p.input, field: this.fieldName(p.field) }, 'title', p.title)) } : {}),
    }
  },
}
