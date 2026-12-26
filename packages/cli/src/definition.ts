/**
 * Kayıt türünün tanım dosyası: addons/<modül>/builder/<kayıt>.json. make:entity her üretimde yazar;
 * `make:entity <modül> --from <dosya>` aynı tanımdan üretir. Komut satırı ve arayüz bu biçimi paylaşır.
 * Biçim denetimi burada, alan ve durum kuralları buildFields ve buildMachine içindedir.
 */
import type { AccessInput } from './access.ts'
import { resolveDesign, type DesignInput } from './design.ts'
import { buildFields, checkLabel, fieldAction, FieldSpecError, refuseGuarded, valueProblem, type Field, type FieldInput } from './fields.ts'
import { buildMachine, type ApprovalInput, type AskInput, type CallInput, type ConditionInput, type Machine } from './machine.ts'
import { buildLines, type Lines, type LinesInput } from './lines.ts'
import { camel, ICON } from './naming.ts'
import { PlanError } from './plan.ts'
import type { OutputInput } from './reports.ts'
import type { FeaturesInput } from './features.ts'
import { resolveRules, type RulesInput } from './rules.ts'

export const DEFINITION_VERSION = 1

/** Modül ayarlarının tanımı: builder/_settings.json (kayıt adı _ ile başlayamaz, çakışmaz) */
export interface SettingsDefinition {
  readonly version: typeof DEFINITION_VERSION
  readonly label?: string
  readonly fields: readonly FieldInput[]
}
export const SETTINGS_FILE = 'builder/_settings.json'

export type Seed = Readonly<Record<string, string>>

export interface EntityDefinition extends AccessInput, OutputInput, FeaturesInput, DesignInput, RulesInput {
  readonly version: typeof DEFINITION_VERSION
  /** kebab: stock-level */
  readonly name: string
  readonly plural?: string
  readonly label?: string
  readonly pluralLabel?: string
  readonly icon?: string
  /** Menüdeki grubun adı; verilmezse "Kayıtlar" */
  readonly menu?: string
  readonly fields: readonly FieldInput[]
  readonly states?: ReadonlyArray<{ readonly id: string; readonly label?: string; readonly editable?: boolean; readonly tone?: string; readonly aside?: boolean }>
  readonly transitions?: ReadonlyArray<{
    readonly id: string
    readonly label?: string
    readonly from: readonly string[]
    readonly to: string
    readonly group?: string
    readonly requireLines?: boolean
    readonly requireFields?: readonly string[]
    readonly ask?: readonly AskInput[]
    readonly bulk?: boolean
    readonly when?: readonly ConditionInput[]
    readonly set?: Readonly<Record<string, string>>
    readonly approval?: ApprovalInput
    readonly call?: CallInput
  }>
  /** Satırlı belge: satır tablosu, satır tutarı ve belge toplamları */
  readonly lines?: LinesInput
  /** Modülle gelen hazır kayıtlar: alan adı → metin değer */
  readonly seeds?: readonly Seed[]
}

// --- Biçim denetimi ---------------------------------------------------------------------------

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Nesnenin anahtarlarını ve türlerini denetler; `?` isteğe bağlı demektir. */
function shape(at: string, value: unknown, keys: Record<string, 'string' | 'boolean' | 'array' | 'number' | 'object'>) {
  if (!isObject(value)) throw new PlanError(`${at}: nesne olmalı`)
  const known = new Map(
    Object.entries(keys).map(([k, t]) => [k.replace('?', ''), { type: t, optional: k.endsWith('?') }])
  )
  for (const k of Object.keys(value)) if (!known.has(k)) throw new PlanError(`${at}: bilinmeyen anahtar "${k}"`)
  for (const [k, { type, optional }] of known) {
    const v = value[k]
    if (v === undefined && optional) continue
    if (type === 'array' ? !Array.isArray(v) : type === 'object' ? !isObject(v) : typeof v !== type)
      throw new PlanError(
        `${at}.${k}: ${{ string: 'metin', boolean: 'true/false', array: 'liste', number: 'sayı', object: 'nesne' }[type]} olmalı`
      )
  }
  return value
}

/** Kontrolün ve düğme koşulunun biçimi (rules.ts) */
const CONDITION = { 'field': 'string', 'op': 'string', 'other?': 'string', 'value?': 'string', 'message?': 'string' } as const

const list = (v: unknown) => (v ?? []) as unknown[]

function checkVersion(d: Record<string, unknown>) {
  if (d.version !== DEFINITION_VERSION)
    throw new PlanError(`tanım sürümü ${String(d.version)} desteklenmiyor (beklenen: ${DEFINITION_VERSION})`)
}

function checkFieldShapes(fields: unknown, at = 'fields') {
  list(fields).forEach((f, i) => {
    const field = shape(`${at}[${i}]`, f, {
      'name': 'string',
      'type': 'string',
      'required?': 'boolean',
      'label?': 'string',
      'default?': 'string',
      'options?': 'array',
      'target?': 'string',
      'pattern?': 'string',
      'format?': 'string',
      'help?': 'string',
      'section?': 'string',
      'copyFrom?': 'string',
      'readOnly?': 'boolean',
      'min?': 'string',
      'max?': 'string',
      'showWhen?': 'object',
      'permission?': 'string',
    })
    if (field.showWhen)
      checkNames(`${at}[${i}].showWhen`, shape(`${at}[${i}].showWhen`, field.showWhen, { 'field': 'string', 'values': 'array', 'required?': 'boolean' }), ['values'])
    list(field.options).forEach((o, j) =>
      shape(`${at}[${i}].options[${j}]`, o, { 'value': 'string', 'label?': 'string' })
    )
  })
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new PlanError(`tanım dosyası geçerli JSON değil: ${(error as Error).message}`)
  }
}

/** Ayarlar tanımı; değişiklik ve üretim aynı biçimi okur. */
export function readSettingsDefinition(text: string): SettingsDefinition {
  const d = shape('tanım', parseJson(text), { 'version': 'number', 'label?': 'string', 'fields': 'array' })
  checkVersion(d)
  checkFieldShapes(d.fields)
  return d as unknown as SettingsDefinition
}

/** JSON metnini tanıma çevirir; biçim hatasında yerini söyler. */
export function readDefinition(text: string): EntityDefinition {
  const d = shape('tanım', parseJson(text), {
    'version': 'number',
    'name': 'string',
    'plural?': 'string',
    'label?': 'string',
    'pluralLabel?': 'string',
    'icon?': 'string',
    'menu?': 'string',
    'fields': 'array',
    'states?': 'array',
    'transitions?': 'array',
    'seeds?': 'array',
    'lines?': 'object',
    'lookups?': 'array',
    'listens?': 'array',
    'panelSlot?': 'boolean',
    'panels?': 'array',
    'export?': 'boolean',
    'reports?': 'array',
    'publishes?': 'array',
    'notifies?': 'array',
    'reminders?': 'array',
    'timeline?': 'boolean',
    'ownership?': 'object',
    'board?': 'object',
    'requiredBy?': 'object',
    'measures?': 'array',
    'calendar?': 'object',
    'customFields?': 'boolean',
    'bulkDelete?': 'boolean',
    'messages?': 'object',
    'title?': 'string',
    'unique?': 'array',
    'list?': 'object',
    'copy?': 'boolean',
    'checks?': 'array',
  })
  checkVersion(d)
  checkFieldShapes(d.fields)
  list(d.states).forEach((s, i) => shape(`states[${i}]`, s, { 'id': 'string', 'label?': 'string', 'editable?': 'boolean', 'tone?': 'string', 'aside?': 'boolean' }))
  list(d.transitions).forEach((t, i) => {
    const step = shape(`transitions[${i}]`, t, {
      'id': 'string',
      'label?': 'string',
      'from': 'array',
      'to': 'string',
      'group?': 'string',
      'requireLines?': 'boolean',
      'requireFields?': 'array',
      'ask?': 'array',
      'bulk?': 'boolean',
      'when?': 'array',
      'set?': 'object',
      'approval?': 'object',
      'call?': 'object',
    })
    list(step.ask).forEach((a, j) => shape(`transitions[${i}].ask[${j}]`, a, { 'field': 'string', 'required?': 'boolean' }))
    list(step.when).forEach((w, j) => shape(`transitions[${i}].when[${j}]`, w, CONDITION))
    if (step.set) checkTexts(`transitions[${i}].set`, step.set)
    if (step.approval) shape(`transitions[${i}].approval`, step.approval, { 'amount?': 'string', 'currency?': 'string' })
    if (step.call) {
      const call = shape(`transitions[${i}].call`, step.call, { 'command': 'string', 'input': 'object', 'result?': 'string', 'once?': 'boolean' })
      checkTexts(`transitions[${i}].call.input`, call.input)
    }
    if (!list(step.requireFields).every((x) => typeof x === 'string'))
      throw new PlanError(`transitions[${i}].requireFields: metin listesi olmalı`)
    if (!list(step.from).every((x) => typeof x === 'string'))
      throw new PlanError(`transitions[${i}].from: metin listesi olmalı`)
  })
  if (d.lines) {
    const lines = shape('lines', d.lines, { 'label?': 'string', 'fields': 'array', 'amount?': 'object', 'totals?': 'array' })
    checkFieldShapes(lines.fields, 'lines.fields')
    if (lines.amount) shape('lines.amount', lines.amount, { 'label?': 'string', 'quantity': 'string', 'price': 'string' })
    list(lines.totals).forEach((t, i) => shape(`lines.totals[${i}]`, t, { 'field': 'string', 'label?': 'string' }))
  }
  list(d.lookups).forEach((l, i) => shape(`lookups[${i}]`, l, { 'field': 'string', 'source': 'string', 'label?': 'string' }))
  list(d.panels).forEach((p, i) =>
    shape(`panels[${i}]`, p, { 'slot': 'string', 'input': 'string', 'field': 'string', 'title?': 'string' })
  )
  checkListens(d.listens)
  checkReports(d.reports)
  checkFeatures(d)
  checkDesign(d)
  list(d.checks).forEach((c, i) => {
    const at = `checks[${i}]`
    const { when } = shape(at, c, { ...CONDITION, 'when?': 'object' })
    if (when) checkNames(`${at}.when`, shape(`${at}.when`, when, { 'field': 'string', 'values': 'array' }), ['values'])
  })
  return { ...d, ...(d.seeds ? { seeds: readSeeds(d.seeds) } : {}) } as unknown as EntityDefinition
}

function checkTexts(at: string, value: unknown): void {
  if (!isObject(value) || !Object.values(value).every((v) => typeof v === 'string'))
    throw new PlanError(`${at}: değerleri metin olan bir nesne olmalı`)
}

export function checkListens(listens: unknown): void {
  if (listens !== undefined && !Array.isArray(listens)) throw new PlanError('listens: liste olmalı')
  list(listens).forEach((l, i) => {
    const at = `listens[${i}]`
    const listen = shape(at, l, {
      'id': 'string',
      'event': 'string',
      'action': 'string',
      'when?': 'array',
      'match?': 'object',
      'set?': 'object',
      'transition?': 'string',
    })
    list(listen.when).forEach((w, j) => shape(`${at}.when[${j}]`, w, { 'path': 'string', 'equals': 'string' }))
    if (listen.match) shape(`${at}.match`, listen.match, { 'path': 'string', 'field': 'string' })
    if (listen.set) checkTexts(`${at}.set`, listen.set)
  })
}

function checkNames(at: string, value: Record<string, unknown>, keys: readonly string[]): void {
  for (const key of keys)
    if (!list(value[key]).every((x) => typeof x === 'string')) throw new PlanError(`${at}.${key}: metin listesi olmalı`)
}

/** Kaydın kendi yeteneklerinin biçimi (features.ts). */
function checkFeatures(d: Record<string, unknown>): void {
  list(d.publishes).forEach((p, i) => {
    const at = `publishes[${i}]`
    checkNames(at, shape(at, p, { 'event': 'string', 'on': 'string', 'fields?': 'array' }), ['fields'])
  })
  list(d.notifies).forEach((n, i) => {
    const at = `notifies[${i}]`
    checkNames(at, shape(at, n, { 'id': 'string', 'on': 'string', 'to': 'array', 'title': 'string' }), ['to'])
  })
  list(d.reminders).forEach((r, i) => {
    const at = `reminders[${i}]`
    checkNames(at, shape(at, r, { 'id': 'string', 'date': 'string', 'to': 'array', 'title': 'string', 'days?': 'number', 'states?': 'array' }), ['to', 'states'])
  })
  if (d.messages) shape('messages', d.messages, { 'email?': 'string' })
  if (d.ownership) {
    const { team } = shape('ownership', d.ownership, { 'field': 'string', 'team?': 'object' })
    if (team) shape('ownership.team', team, { 'field': 'string', 'members': 'string', 'lead?': 'string' })
  }
  if (d.board) checkNames('board', shape('board', d.board, { 'by': 'string', 'order?': 'string', 'amount?': 'string', 'fields?': 'array', 'states?': 'array', 'label?': 'string' }), ['fields', 'states'])
  if (d.requiredBy) checkTexts('requiredBy.rules', shape('requiredBy', d.requiredBy, { 'field': 'string', 'rules': 'object' }).rules)
  list(d.measures).forEach((m, i) =>
    shape(`measures[${i}]`, m, { 'name': 'string', 'label?': 'string', 'left': 'string', 'right': 'string', 'percent?': 'boolean', 'op?': 'string' })
  )
  if (d.calendar) shape('calendar', d.calendar, { 'date': 'string', 'label?': 'string' })
}

/** Ekran tasarımının biçimi (design.ts). */
function checkDesign(d: Record<string, unknown>): void {
  list(d.unique).forEach((u, i) => checkNames(`unique[${i}]`, shape(`unique[${i}]`, u, { fields: 'array' }), ['fields']))
  if (!d.list) return
  const view = shape('list', d.list, { 'columns?': 'array', 'sort?': 'object' })
  checkNames('list', view, ['columns'])
  if (view.sort) shape('list.sort', view.sort, { 'field': 'string', 'desc?': 'boolean' })
}

function checkReports(reports: unknown): void {
  list(reports).forEach((r, i) => {
    const at = `reports[${i}]`
    const report = shape(at, r, { 'id': 'string', 'label?': 'string', 'date?': 'string', 'filters?': 'array', 'groups?': 'array', 'totals?': 'array', 'states?': 'array' })
    checkNames(at, report, ['filters', 'groups', 'totals', 'states'])
  })
}

export function readSeeds(value: unknown): Seed[] {
  if (!Array.isArray(value)) throw new PlanError('seeds: liste olmalı')
  return value.map((s: unknown, i) => {
    if (!isObject(s) || !Object.values(s).every((v) => typeof v === 'string'))
      throw new PlanError(`seeds[${i}]: değerleri metin olan bir nesne olmalı (örnek: {"code":"KG","name":"Kilogram"})`)
    return s as Seed
  })
}

// --- İçerik denetimi --------------------------------------------------------------------------

export interface CheckedDefinition {
  readonly fields: Field[]
  readonly machine?: Machine
  readonly seeds?: readonly Seed[]
  readonly lines?: Lines
}

export function checkDefinition(d: EntityDefinition): CheckedDefinition {
  checkLabel('kayıt adı', d.label)
  checkLabel('çoğul ad', d.pluralLabel)
  checkLabel('menü grubu', d.menu)
  if (d.icon && !ICON.test(d.icon)) throw new FieldSpecError(`"${d.icon}": simge biçimi uygun değil (örnek: ti ti-box)`)
  const fields = buildFields(d.fields, { record: true })
  if (!!d.states?.length !== !!d.transitions?.length)
    throw new FieldSpecError('--states ve --transitions birlikte verilmeli')
  const machine = d.states?.length ? buildMachine(d.states, d.transitions!) : undefined
  for (const t of machine?.transitions ?? [])
    for (const name of t.requireFields ?? []) {
      const f = fields.find((x) => x.name === name)
      if (!f || f.type === 'bool') throw new FieldSpecError(`"${t.id}": "${name}" zorunlu tutulabilen bir alan değil`)
      if (f.showWhen) throw new FieldSpecError(`"${t.id}": "${name}" her zaman görünmüyor; düğme için zorunlu tutulamaz`)
    }
  for (const t of machine?.transitions ?? []) checkAsk(d, t, fields)
  if (machine && fields.some((f) => f.name === 'status'))
    throw new FieldSpecError('"status" alanı durum makinesiyle birlikte kullanılamaz')
  if (fields.some((f) => f.type === 'secret') && machine?.transitions.some((t) => t.id === 'reveal'))
    throw new FieldSpecError('"reveal": gizli alanı gösteren düğmenin izni ve adresi bu adı kullanır; düğmenin kodunu değiştirin')
  const guarded = new Set(fields.flatMap((f) => (f.permission ? [fieldAction(f.permission)] : [])))
  const taken = machine?.transitions.find((t) => guarded.has(t.id))
  if (taken) throw new FieldSpecError(`"${taken.id}": izne bağlı alanın izni bu adı kullanır; düğmenin kodunu değiştirin`)
  if (d.seeds?.length) checkSeeds(fields, d.seeds)
  resolveDesign(d, { fields, machine })
  resolveRules(d, { fields, machine, ownership: d.ownership, unique: d.unique })
  const lines = d.lines ? buildLines(d.lines, camel(d.name), fields) : undefined
  if (!lines && machine?.transitions.some((t) => t.requireLines))
    throw new FieldSpecError('satır isteyen düğme yalnızca satırlı belgede kullanılır (--lines)')
  return {
    fields,
    ...(machine ? { machine } : {}),
    ...(d.seeds?.length ? { seeds: d.seeds } : {}),
    ...(lines ? { lines } : {}),
  }
}

/** Düğmenin sorduğu alanlar kaydın kendi alanlarıdır; değer durumla birlikte yazılır. */
function checkAsk(d: EntityDefinition, t: Machine['transitions'][number], fields: readonly Field[]): void {
  const seen = new Set<string>()
  for (const { field: name, required } of t.ask ?? []) {
    const at = `"${t.id}" düğmesinin sorduğu "${name}"`
    const f = fields.find((x) => x.name === name)
    if (!f) throw new FieldSpecError(`${at}: alan yok`)
    if (seen.has(name)) throw new FieldSpecError(`${at}: iki kez eklenmiş`)
    seen.add(name)
    refuseGuarded(at, f)
    if (f.type === 'number' || f.type === 'code') throw new FieldSpecError(`${at}: ${f.type} alanı düğmeyle değiştirilemez`)
    if (f.showWhen) throw new FieldSpecError(`${at}: koşullu alan sorulamaz; kayıt düzenlenince silinebilir`)
    if (f.target && !f.target.module && f.target.entity === d.name) throw new FieldSpecError(`${at}: kaydın kendisine bağlantı sorulamaz`)
    if (d.ownership?.field === name) throw new FieldSpecError(`${at}: kaydın sahibi düğmeyle değiştirilemez`)
    if (d.ownership?.team?.field === name) throw new FieldSpecError(`${at}: kaydın ekibi düğmeyle değiştirilemez`)
    if (required && f.type === 'bool') throw new FieldSpecError(`${at}: evet/hayır alanı zorunlu tutulamaz`)
    if (f.required && f.type !== 'bool' && !required) throw new FieldSpecError(`${at}: kayıtta zorunlu olan alan düğmede de zorunlu olmalı`)
  }
}

function checkSeeds(fields: readonly Field[], seeds: readonly Seed[]): void {
  const code = fields.find((f) => f.type === 'code' && f.required)
  if (!code) throw new FieldSpecError('hazır kayıt için zorunlu bir code alanı gerekli (kayıt kodundan tanınır)')
  const seen = new Set<string>()
  seeds.forEach((seed, i) => {
    const at = `${i + 1}. hazır kayıt`
    for (const [name, value] of Object.entries(seed)) {
      const f = fields.find((x) => x.name === name)
      if (!f) throw new FieldSpecError(`${at}: "${name}" alanı yok`)
      refuseGuarded(at, f)
      if (f.readOnly) throw new FieldSpecError(`${at}: salt okunur "${name}" alanı hazır kayıtta verilemez`)
      if (f.type === 'relation' || f.type === 'number')
        throw new FieldSpecError(`${at}: ${f.type} alanı (${name}) hazır kayıtta verilemez`)
      const problem = valueProblem(f, value)
      if (problem) throw new FieldSpecError(`${at}, ${name}: "${value}" uygun değil (${problem})`)
    }
    for (const f of fields)
      if (f.required && f.type !== 'number' && f.type !== 'bool' && !seed[f.name]?.trim())
        throw new FieldSpecError(`${at}: zorunlu "${f.name}" alanı eksik`)
    for (const { name, showWhen } of fields) {
      if (!showWhen) continue
      const by = fields.find((x) => x.name === showWhen.field)!
      const shown = showWhen.values.includes(seed[by.name]?.trim() || (by.type === 'bool' ? (by.default ?? 'false') : ''))
      if (shown && showWhen.required && !seed[name]?.trim()) throw new FieldSpecError(`${at}: göründüğünde zorunlu "${name}" alanı eksik`)
      if (!shown && seed[name]?.trim()) throw new FieldSpecError(`${at}: "${name}" bu kayıtta görünmüyor; değer verilemez`)
    }
    if (seen.has(seed[code.name]!)) throw new FieldSpecError(`${at}: "${seed[code.name]}" kodu iki kez verilmiş`)
    seen.add(seed[code.name]!)
  })
}

// --- Yazma ------------------------------------------------------------------------------------

/** Denetlenmiş alanı dosyadaki biçimine çevirir. */
export const fieldInput = (f: Field): FieldInput => ({
  name: f.name,
  type: f.type,
  ...(f.required && f.type !== 'number' ? { required: true } : {}),
  label: f.label,
  ...(f.default !== undefined ? { default: f.default } : {}),
  ...(f.options ? { options: f.options } : {}),
  ...(f.target ? { target: [f.target.module, f.target.entity].filter(Boolean).join('.') } : {}),
  ...(f.pattern ? { pattern: f.pattern } : {}),
  ...(f.format ? { format: f.format } : {}),
  ...(f.help ? { help: f.help } : {}),
  ...(f.section ? { section: f.section } : {}),
  ...(f.copyFrom ? { copyFrom: f.copyFrom } : {}),
  ...(f.readOnly ? { readOnly: true } : {}),
  ...(f.min !== undefined ? { min: f.min } : {}),
  ...(f.max !== undefined ? { max: f.max } : {}),
  ...(f.showWhen ? { showWhen: f.showWhen } : {}),
  ...(f.permission ? { permission: f.permission } : {}),
})

/** Denetlenmiş satır tanımını dosyadaki biçimine çevirir. */
export const linesInput = (l: Lines): LinesInput => ({
  label: l.label,
  fields: l.fields.map(fieldInput),
  ...(l.amount ? { amount: l.amount } : {}),
  ...(l.totals.length ? { totals: l.totals.map(({ field, label }) => ({ field, label })) } : {}),
})

export const definitionText = (d: EntityDefinition | SettingsDefinition) => `${JSON.stringify(d, null, 2)}\n`
