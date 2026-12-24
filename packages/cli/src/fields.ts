/**
 * Alan tanımı: `ad:tür[!][=Etiket]`, virgülle ayrılır.
 * Örnek: `code:code!=Kod,name:text!=Ad,capacity:decimal=Kapasite,active:bool=Etkin`
 * Seçim listesi seçeneklerini, kayıt bağlantısı hedefini parantez içinde alır:
 * `kind:select(standard=Standart|cold=Soğuk hava)!=Tür,partnerId:relation(contacts.partner)=Cari`
 * Etiketten önceki `~değer` yeni kayıt formunun varsayılanıdır: `active:bool~true=Etkin`, `openedOn:date~today`.
 * `no:number(TL-{YYYY}-{SEQ:5})=Belge no` numarayı kayıt açılırken seriden alır; elle girilmez.
 * `!` zorunlu demektir. Tür eşlemesi migration, satır türü, DTO, doğrulama ve form bileşenini belirler.
 */
import { CAMEL, column, KEBAB, labelProblem, q, upperFirst } from './naming.ts'

export const FIELD_TYPES = [
  'text',
  'code',
  'textarea',
  'int',
  'decimal',
  'money',
  'date',
  'bool',
  'select',
  'relation',
  'number',
] as const
export type FieldType = (typeof FIELD_TYPES)[number]

export interface SelectOption {
  readonly value: string
  readonly label: string
}

/** relation(warehouse): aynı modül; relation(contacts.partner): başka modül. */
export interface RelationTarget {
  readonly module?: string
  readonly entity: string
}

export interface Field {
  readonly name: string
  readonly column: string
  readonly type: FieldType
  readonly required: boolean
  readonly label: string
  /** Yalnızca select */
  readonly options?: readonly SelectOption[]
  /** Yalnızca relation */
  readonly target?: RelationTarget
  /** Yeni kayıt formunda dolu gelen değer (metin olarak); tarihte `today`, kullanıcı bağlantısında `me` olabilir */
  readonly default?: string
  /** Bağlı kaydın alanından gelen değer: "stageId.probability" (features.ts) */
  readonly copyFrom?: string
  /** Yalnızca number: numara serisi biçimi */
  readonly pattern?: string
}

/** Her kayıtta bulunan, alan olarak verilemeyecek adlar. */
const RESERVED = new Set(['id', 'companyId', 'version', 'createdAt', 'updatedAt'])

export class FieldSpecError extends Error {}

export function checkLabel(at: string, label: string | undefined): void {
  const problem = label === undefined ? undefined : labelProblem(label)
  if (problem) throw new FieldSpecError(`${at}: etiket uygun değil (${problem})`)
}

/** Virgülle ayırır; parantez içindeki virgüle dokunmaz (seçenek etiketi: `a=Küçük, orta`). */
function splitFields(spec: string): string[] {
  const out = ['']
  let depth = 0
  for (const ch of spec) {
    if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
    if (ch === ',' && depth === 0) out.push('')
    else out[out.length - 1] += ch
  }
  if (depth) throw new FieldSpecError(`"${out.at(-1)!.trim()}": parantez kapanmamış`)
  return out.map((s) => s.trim()).filter(Boolean)
}

/** Türün parantezini ayırır: `kind:select(a=X (y)|b)!=Tür` için arg `a=X (y)|b`, kalan `kind:select!=Tür`. */
function takeArgument(raw: string): { head: string; arg?: string } {
  const start = /^[^:=!(]+:[a-z]+\(/.exec(raw)?.[0].length
  if (!start) return { head: raw }
  let depth = 1
  let end = start
  while (depth && end < raw.length) depth += raw[end] === '(' ? (end++, 1) : raw[end++] === ')' ? -1 : 0
  return { head: raw.slice(0, start - 1) + raw.slice(end), arg: raw.slice(start, end - 1) }
}

const DEFAULT_CHECK: Partial<Record<FieldType, [RegExp, string]>> = {
  code: [/^[A-Z0-9_-]{1,30}$/, 'büyük harf, rakam, - ve _'],
  int: [/^\d{1,9}$/, 'tam sayı'],
  decimal: [/^-?\d{1,13}(\.\d{1,4})?$/, 'noktalı ondalık sayı (örnek: 12.5)'],
  money: [/^-?\d{1,13}(\.\d{1,4})?$/, 'noktalı ondalık sayı (örnek: 12.5)'],
  date: [/^\d{4}-\d{2}-\d{2}$/, 'YYYY-AA-GG'],
  bool: [/^(true|false)$/, 'true ya da false'],
}

/** Alan değerini (varsayılan, hazır kayıt) türüne göre denetler; uygunsa undefined, değilse beklenen biçim. */
export function valueProblem(f: Pick<Field, 'type' | 'options'>, value: string): string | undefined {
  if (f.type === 'select')
    return f.options!.some((o) => o.value === value) ? undefined : f.options!.map((o) => o.value).join(', ')
  if (f.type === 'date' && Number.isNaN(Date.parse(value))) return 'geçerli bir tarih'
  const max = f.type === 'textarea' ? 2000 : 200
  if ((f.type === 'text' || f.type === 'textarea') && value.length > max) return `en çok ${max} karakter`
  const check = DEFAULT_CHECK[f.type]
  return check && !check[0].test(value) ? check[1] : undefined
}

/** Oturumdaki kullanıcı varsayılanı ve bildirim alıcısı olabilen alan */
export const isUser = (f: Pick<Field, 'type' | 'target'>) => f.type === 'relation' && f.target?.module === 'base' && f.target.entity === 'user'
export const ME = 'me'

function checkDefault(at: string, f: Field): void {
  if (f.default === undefined) return
  if (f.default === ME && isUser(f)) return
  if (f.type === 'relation' || f.type === 'number')
    throw new FieldSpecError(`${at}: ${f.type} alanı varsayılan değer almaz${f.type === 'relation' ? ' (kullanıcı bağlantısında yalnızca "me")' : ''}`)
  if (f.type === 'date' && f.default === 'today') return
  const problem = valueProblem(f, f.default)
  if (problem) throw new FieldSpecError(`${at}: varsayılan değer "${f.default}" uygun değil (${problem})`)
}

const PATTERN = /^(?:[A-Za-z0-9/_-]|\{YYYY\}|\{YY\}|\{MM\}|\{SEQ(?::[1-9])?\})+$/

function checkPattern(at: string, arg: string | undefined): string {
  const pattern = (arg ?? '').trim()
  if (!PATTERN.test(pattern) || pattern.split('{SEQ').length !== 2)
    throw new FieldSpecError(
      `${at}: numara biçimi bir {SEQ} içermeli; {YYYY}, {YY}, {MM} kullanılabilir (örnek: number(TL-{YYYY}-{SEQ:5}))`
    )
  if (/\{MM\}/.test(pattern) && !/\{YY(YY)?\}/.test(pattern))
    throw new FieldSpecError(`${at}: aylık seride yıl da olmalı ({YYYY} ya da {YY}); yoksa numaralar çakışır`)
  return pattern
}

/** Sayacın sıfırlanma dönemi biçimden çıkar: {MM} aylık, yıl varsa yıllık, yoksa hiç. */
export const resetOf = (pattern: string) =>
  pattern.includes('{MM}') ? 'monthly' : pattern.includes('{YY') ? 'yearly' : 'never'

/** SQLite ve PostgreSQL'in tırnaksız kolon adı olarak kabul etmediği sözcükler. */
const SQL_WORDS = new Set(
  (
    'add all alter analyse analyze and any array as asc asymmetric authorization autoincrement between binary both ' +
    'cascade case cast check collate collation column commit concurrently constraint create cross current_date ' +
    'current_role current_time current_timestamp current_user default deferrable deferred delete desc distinct do ' +
    'drop else end escape except exists false fetch for foreign freeze from full grant group having ilike in index ' +
    'initially inner insert intersect into is isnull join lateral leading left like limit localtime localtimestamp ' +
    'natural not nothing notnull null offset on only or order outer overlaps placing primary references returning ' +
    'right select session_user set similar some symmetric table tablesample then to trailing transaction true union ' +
    'unique update user using values variadic verbose when where window with'
  ).split(' ')
)

/** Alanın kolon adı; SQL sözcüğüyle çakışırsa sonuna _value eklenir (limit → limit_value). */
function columnOf(name: string): string {
  const plain = column(name)
  return SQL_WORDS.has(plain) ? `${plain}_value` : plain
}

const OPTION = /^[A-Za-z0-9][A-Za-z0-9_-]{0,29}$/

/** Alanın ham tanımı: komut satırı metni ve tanım dosyası (builder/<kayıt>.json) buna çevrilir. */
export interface FieldInput {
  readonly name: string
  readonly type: string
  readonly required?: boolean
  readonly label?: string
  readonly default?: string
  readonly options?: ReadonlyArray<{ readonly value: string; readonly label?: string }>
  /** relation hedefi: warehouse ya da contacts.partner */
  readonly target?: string
  readonly pattern?: string
  readonly copyFrom?: string
}

/**
 * `allow`: komut girdisi gibi kayıt dışı yerlerde kullanılabilecek ayrılmış adlar (örnek: id).
 * `record`: kayıt türü alanları; numara serisi ve varsayılan değer yalnızca burada anlamlıdır.
 */
export interface FieldRules {
  readonly allow?: readonly string[]
  readonly record?: boolean
}

function checkOptions(at: string, options: FieldInput['options']): SelectOption[] {
  const out: SelectOption[] = []
  for (const { value, label } of options ?? []) {
    if (!OPTION.test(value))
      throw new FieldSpecError(`${at}: seçenek değeri "${value}" en çok 30 harf, rakam, - ve _ olmalı`)
    if (out.some((o) => o.value === value)) throw new FieldSpecError(`${at}: "${value}" seçeneği iki kez tanımlanmış`)
    checkLabel(`${at}: "${value}"`, label)
    out.push({ value, label: label?.trim() || value })
  }
  if (out.length < 2)
    throw new FieldSpecError(`${at}: en az iki seçenek gerekli (örnek: kind:select(standard=Standart|cold=Soğuk)=Tür)`)
  return out
}

function checkTarget(at: string, target: string | undefined): RelationTarget {
  const parts = (target ?? '').trim().split('.')
  if (parts.length > 2 || !parts.every((p) => KEBAB.test(p)))
    throw new FieldSpecError(
      `${at}: hedef kayıt gerekli (örnek: warehouseId:relation(warehouse) ya da partnerId:relation(contacts.partner))`
    )
  return parts.length === 2 ? { module: parts[0]!, entity: parts[1]! } : { entity: parts[0]! }
}

/** Ham tanımları denetler; komut satırı ve tanım dosyası aynı kurallardan geçer. */
export function buildFields(inputs: readonly FieldInput[], rules: FieldRules = {}): Field[] {
  const out: Field[] = []
  for (const input of inputs) {
    const { name } = input
    const type = input.type as FieldType
    const at = `"${name}:${type}"`
    if (!CAMEL.test(name)) throw new FieldSpecError(`"${name}": alan adı camelCase olmalı (örnek: taxNumber)`)
    if (RESERVED.has(name) && !rules.allow?.includes(name))
      throw new FieldSpecError(`"${name}": bu ad her kayıtta zaten var`)
    if (!FIELD_TYPES.includes(type)) throw new FieldSpecError(`${at}: tür ${FIELD_TYPES.join(', ')} olmalı`)
    if (out.some((f) => f.name === name)) throw new FieldSpecError(`"${name}": iki kez tanımlanmış`)
    if (!rules.record && (type === 'number' || input.default !== undefined))
      throw new FieldSpecError(`${at}: numara serisi ve varsayılan değer yalnızca kayıt türü alanlarında kullanılır`)
    checkLabel(at, input.label)
    const field: Field = {
      name,
      column: columnOf(name),
      type,
      required: input.required === true || type === 'number',
      label: input.label?.trim() || upperFirst(column(name).replace(/_/g, ' ')),
      ...(type === 'select' ? { options: checkOptions(at, input.options) } : {}),
      ...(type === 'relation' ? { target: checkTarget(at, input.target) } : {}),
      ...(type === 'number' ? { pattern: checkPattern(at, input.pattern) } : {}),
      ...(input.default !== undefined ? { default: input.default.trim() } : {}),
      ...(input.copyFrom ? { copyFrom: input.copyFrom.trim() } : {}),
    }
    if (out.some((f) => f.column === field.column))
      throw new FieldSpecError(`"${name}": kolon adı (${field.column}) başka bir alanla çakışıyor`)
    checkDefault(at, field)
    out.push(field)
  }
  if (!out.length) throw new FieldSpecError('en az bir alan gerekli')
  if (out.filter((f) => f.type === 'code').length > 1) throw new FieldSpecError('en çok bir code alanı olabilir')
  if (out.filter((f) => f.type === 'number').length > 1) throw new FieldSpecError('en çok bir number alanı olabilir')
  if (out.every((f) => f.type === 'number')) throw new FieldSpecError('numaradan başka en az bir alan gerekli')
  return out
}

/** Komut satırındaki alan metnini ham tanımlara çevirir. */
export function parseFields(spec: string, rules: FieldRules = {}): Field[] {
  const inputs = splitFields(spec).map((raw): FieldInput => {
    const { head, arg } = takeArgument(raw)
    const m = /^([^:=!(]+):([a-z]+)(!?)(?:~([^=]*))?(?:=(.+))?$/s.exec(head)
    if (!m) throw new FieldSpecError(`"${raw}": ad:tür[!][~varsayılan][=Etiket] biçiminde olmalı`)
    const [, name = '', type = '', bang, fallback, label] = m
    if (arg !== undefined && !['select', 'relation', 'number'].includes(type))
      throw new FieldSpecError(`"${raw}": ${type} türü parantez almaz`)
    const options = (arg ?? '')
      .split('|')
      .map((o) => o.trim())
      .filter(Boolean)
      .map((o) => {
        const [value = '', text] = o.split(/=(.*)/s, 2).map((part) => part.trim())
        return { value, ...(text ? { label: text } : {}) }
      })
    return {
      name,
      type,
      required: bang === '!',
      ...(label ? { label } : {}),
      ...(fallback !== undefined ? { default: fallback } : {}),
      ...(type === 'select' ? { options } : {}),
      ...(type === 'relation' && arg !== undefined ? { target: arg } : {}),
      ...(type === 'number' && arg !== undefined ? { pattern: arg } : {}),
    }
  })
  return buildFields(inputs, rules)
}

/** Ayarlarda ve satırlarda oturumdaki kullanıcı varsayılanı ve bağlı kayıttan kopyalama yoktur. */
export function rejectRecordOnly(fields: readonly Field[]): void {
  const f = fields.find((x) => x.copyFrom || (x.default === ME && isUser(x)))
  if (f) throw new FieldSpecError(`"${f.name}": ${f.copyFrom ? 'bağlı kayıttan kopyalama' : '"me" varsayılanı'} yalnızca kaydın başlık alanlarında kullanılır`)
}

/** Kullanıcının girdiği alanlar: belge numarası sistemden gelir. */
export const inputFields = (fields: readonly Field[]) => fields.filter((f) => f.type !== 'number')
/** Listede bağlantı olan alan: number, yoksa code, yoksa ilk metin alanı. */
export const keyField = (fields: readonly Field[]) =>
  fields.find((f) => f.type === 'number') ??
  fields.find((f) => f.type === 'code') ??
  fields.find((f) => f.type === 'text')
/** Kayıt başlığı: name adlı metin alanı, yoksa ilk metin alanı, yoksa anahtar. */
export const titleField = (fields: readonly Field[]) =>
  fields.find((f) => f.type === 'text' && f.name === 'name') ??
  fields.find((f) => f.type === 'text' && f !== keyField(fields)) ??
  keyField(fields)

// --- Tür eşlemesi -----------------------------------------------------------------------------

/** SQLite kolon tanımı (Bölüm 7.3 taşınabilir türler: TEXT, INTEGER). */
export function sqlColumn(f: Field): string {
  switch (f.type) {
    case 'text':
    case 'code':
    case 'textarea':
      return `${f.column} TEXT NOT NULL DEFAULT ''`
    case 'bool':
      return `${f.column} INTEGER NOT NULL DEFAULT 0`
    case 'int':
      return f.required ? `${f.column} INTEGER NOT NULL` : `${f.column} INTEGER`
    default:
      // decimal, money, date, select, relation: ondalık ve tarih metin olarak saklanır (kayan nokta yok)
      return f.required ? `${f.column} TEXT NOT NULL` : `${f.column} TEXT`
  }
}

/** Satır (DB) türü */
export function rowType(f: Field): string {
  if (f.type === 'bool') return 'number'
  if (f.type === 'int') return f.required ? 'number' : 'number | null'
  return isTextual(f) || f.required ? 'string' : 'string | null'
}

/** `'standard' | 'cold'` */
export const unionType = (f: Field) => (f.options ?? []).map((o) => q(o.value)).join(' | ')

/** DTO türü; `selectType` verilirse seçim listesinin adlandırılmış türü kullanılır. */
export function dtoType(f: Field, selectType = unionType(f)): string {
  if (f.type === 'bool') return 'boolean'
  if (f.type === 'select') return f.required ? selectType : `${selectType} | null`
  return rowType(f)
}

/** Komut girdisindeki tür (zorunlu olmayanlar `?` ile) */
export function inputType(f: Field, selectType = unionType(f)): string {
  if (f.type === 'select') return selectType
  if (f.type === 'bool') return 'boolean'
  if (f.type === 'int') return 'number'
  return 'string'
}

export const isTextual = (f: Field) => f.type === 'text' || f.type === 'code' || f.type === 'textarea'
export const isNumeric = (f: Field) => f.type === 'int' || f.type === 'decimal' || f.type === 'money'
