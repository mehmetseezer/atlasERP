/**
 * Kayıt türünün tanım dosyası: addons/<modül>/builder/<kayıt>.json. make:entity her üretimde yazar;
 * `make:entity <modül> --from <dosya>` aynı tanımdan üretir. Komut satırı ve arayüz bu biçimi paylaşır.
 * Biçim denetimi burada, alan ve durum kuralları buildFields ve buildMachine içindedir.
 */
import { buildFields, checkLabel, FieldSpecError, valueProblem, type Field, type FieldInput } from './fields.ts'
import { buildMachine, type Machine } from './machine.ts'
import { buildLines, type Lines, type LinesInput } from './lines.ts'
import { camel, ICON } from './naming.ts'
import { PlanError } from './plan.ts'

export const DEFINITION_VERSION = 1

/** Modül ayarlarının tanımı: builder/_settings.json (kayıt adı _ ile başlayamaz, çakışmaz) */
export interface SettingsDefinition {
  readonly version: typeof DEFINITION_VERSION
  readonly label?: string
  readonly fields: readonly FieldInput[]
}
export const SETTINGS_FILE = 'builder/_settings.json'

export type Seed = Readonly<Record<string, string>>

export interface EntityDefinition {
  readonly version: typeof DEFINITION_VERSION
  /** kebab: stock-level */
  readonly name: string
  readonly plural?: string
  readonly label?: string
  readonly pluralLabel?: string
  readonly icon?: string
  readonly fields: readonly FieldInput[]
  readonly states?: ReadonlyArray<{ readonly id: string; readonly label?: string }>
  readonly transitions?: ReadonlyArray<{
    readonly id: string
    readonly label?: string
    readonly from: readonly string[]
    readonly to: string
    readonly group?: string
    readonly requireLines?: boolean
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
    })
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
    'fields': 'array',
    'states?': 'array',
    'transitions?': 'array',
    'seeds?': 'array',
    'lines?': 'object',
  })
  checkVersion(d)
  checkFieldShapes(d.fields)
  list(d.states).forEach((s, i) => shape(`states[${i}]`, s, { 'id': 'string', 'label?': 'string' }))
  list(d.transitions).forEach((t, i) => {
    const step = shape(`transitions[${i}]`, t, {
      'id': 'string',
      'label?': 'string',
      'from': 'array',
      'to': 'string',
      'group?': 'string',
      'requireLines?': 'boolean',
    })
    if (!list(step.from).every((x) => typeof x === 'string'))
      throw new PlanError(`transitions[${i}].from: metin listesi olmalı`)
  })
  if (d.lines) {
    const lines = shape('lines', d.lines, { 'label?': 'string', 'fields': 'array', 'amount?': 'object', 'totals?': 'array' })
    checkFieldShapes(lines.fields, 'lines.fields')
    if (lines.amount) shape('lines.amount', lines.amount, { 'label?': 'string', 'quantity': 'string', 'price': 'string' })
    list(lines.totals).forEach((t, i) => shape(`lines.totals[${i}]`, t, { 'field': 'string', 'label?': 'string' }))
  }
  return { ...d, ...(d.seeds ? { seeds: readSeeds(d.seeds) } : {}) } as unknown as EntityDefinition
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
  if (d.icon && !ICON.test(d.icon)) throw new FieldSpecError(`"${d.icon}": simge biçimi uygun değil (örnek: ti ti-box)`)
  const fields = buildFields(d.fields, { record: true })
  if (!!d.states?.length !== !!d.transitions?.length)
    throw new FieldSpecError('--states ve --transitions birlikte verilmeli')
  const machine = d.states?.length ? buildMachine(d.states, d.transitions!) : undefined
  if (machine && fields.some((f) => f.name === 'status'))
    throw new FieldSpecError('"status" alanı durum makinesiyle birlikte kullanılamaz')
  if (d.seeds?.length) checkSeeds(fields, d.seeds)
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

function checkSeeds(fields: readonly Field[], seeds: readonly Seed[]): void {
  const code = fields.find((f) => f.type === 'code' && f.required)
  if (!code) throw new FieldSpecError('hazır kayıt için zorunlu bir code alanı gerekli (kayıt kodundan tanınır)')
  const seen = new Set<string>()
  seeds.forEach((seed, i) => {
    const at = `${i + 1}. hazır kayıt`
    for (const [name, value] of Object.entries(seed)) {
      const f = fields.find((x) => x.name === name)
      if (!f) throw new FieldSpecError(`${at}: "${name}" alanı yok`)
      if (f.type === 'relation' || f.type === 'number')
        throw new FieldSpecError(`${at}: ${f.type} alanı (${name}) hazır kayıtta verilemez`)
      const problem = valueProblem(f, value)
      if (problem) throw new FieldSpecError(`${at}, ${name}: "${value}" uygun değil (${problem})`)
    }
    for (const f of fields)
      if (f.required && f.type !== 'number' && f.type !== 'bool' && !seed[f.name]?.trim())
        throw new FieldSpecError(`${at}: zorunlu "${f.name}" alanı eksik`)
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
})

/** Denetlenmiş satır tanımını dosyadaki biçimine çevirir. */
export const linesInput = (l: Lines): LinesInput => ({
  label: l.label,
  fields: l.fields.map(fieldInput),
  ...(l.amount ? { amount: l.amount } : {}),
  ...(l.totals.length ? { totals: l.totals.map(({ field, label }) => ({ field, label })) } : {}),
})

export const definitionText = (d: EntityDefinition | SettingsDefinition) => `${JSON.stringify(d, null, 2)}\n`
