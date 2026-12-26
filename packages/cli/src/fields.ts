/**
 * Alan tanımı: `ad:tür[!][=Etiket]`, virgülle ayrılır.
 * Örnek: `code:code!=Kod,name:text!=Ad,capacity:decimal=Kapasite,active:bool=Etkin`
 * Seçim listesi seçeneklerini, kayıt bağlantısı hedefini parantez içinde alır:
 * `kind:select(standard=Standart|cold=Soğuk hava)!=Tür,partnerId:relation(contacts.partner)=Cari`
 * Etiketten önceki `~değer` yeni kayıt formunun varsayılanıdır: `active:bool~true=Etkin`, `openedOn:date~today`.
 * `no:number(TL-{YYYY}-{SEQ:5})=Belge no` numarayı kayıt açılırken seriden alır; elle girilmez.
 * `email:text(email)=E-posta` metnin biçimini denetler: email, phone, url ya da time.
 * `nationalId:secret(tckn)=TCKN` şifreli saklanır, maskeli görünür; biçim tckn, iban ya da text'tir (ADR-0017).
 * `!` zorunlu demektir. Tür eşlemesi migration, satır türü, DTO, doğrulama ve form bileşenini belirler.
 */
import { compareDecimals, SECRET_FORMATS, TEXT_FORMATS, type SecretFormat, type TextFormat } from '@atlas/sdk'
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
  'secret',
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
  /** secret: denetimi ve maskeyi belirler; text: girilen metnin biçimi */
  readonly format?: SecretFormat | TextFormat
  /** Formda alanın altında duran açıklama */
  readonly help?: string
  /** Formda alanın durduğu bölümün başlığı; verilmezse kaydın ilk bölümü (uzun metinde "Notlar") */
  readonly section?: string
  /** Değerini sistem yazar (düğme, olay, elle yazılan kod): formda okunur, komut girdisinde yoktur */
  readonly readOnly?: boolean
  /** Yalnızca int, decimal, money: noktalı metin, sınırlar dahil */
  readonly min?: string
  readonly max?: string
  readonly showWhen?: ShowWhen
  /** Değeri yalnızca bu izni olan görür ve değiştirir: `cost` → <modül>.<kayıt>.read-cost */
  readonly permission?: string
}

/** Alan yalnızca başka bir alan bu değerlerden birindeyken görünür; görünmeyen alan boş kaydedilir. */
export interface ShowWhen {
  /** Aynı formdaki select ya da bool alanı */
  readonly field: string
  readonly values: readonly string[]
  /** Göründüğünde doldurulması zorunlu */
  readonly required?: boolean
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
export function valueProblem(f: Pick<Field, 'type' | 'options' | 'min' | 'max' | 'format'>, value: string): string | undefined {
  if (f.type === 'select')
    return f.options!.some((o) => o.value === value) ? undefined : f.options!.map((o) => o.value).join(', ')
  if (f.type === 'date' && Number.isNaN(Date.parse(value))) return 'geçerli bir tarih'
  const max = f.type === 'textarea' ? 2000 : 200
  if ((f.type === 'text' || f.type === 'textarea') && value.length > max) return `en çok ${max} karakter`
  if (f.type === 'text' && f.format && value && !textFormat(f)!.pattern.test(value)) return textFormat(f)!.message
  // En az değeri eksi olan tam sayı alanı eksi değer alır.
  const check = f.type === 'int' && f.min?.startsWith('-') ? SIGNED : DEFAULT_CHECK[f.type]
  if (check && !check[0].test(value)) return check[1]
  return isNumeric(f) && outOfRange(value, f) ? rangeText(f) : undefined
}

const SIGNED: [RegExp, string] = [/^-?\d{1,9}$/, 'tam sayı']
type Range = Pick<Field, 'min' | 'max'>
export const outOfRange = (value: string, { min, max }: Range): boolean =>
  (min !== undefined && compareDecimals(value, min) < 0) || (max !== undefined && compareDecimals(value, max) > 0)
/** "En az 0, en çok 100" */
export const rangeText = ({ min, max }: Range): string =>
  upperFirst([min === undefined ? '' : `en az ${min}`, max === undefined ? '' : `en çok ${max}`].filter(Boolean).join(', '))

function checkRange(at: string, f: Field): void {
  if (f.min === undefined && f.max === undefined) return
  if (!isNumeric(f)) throw new FieldSpecError(`${at}: en az ve en çok değer yalnızca sayı alanında verilir`)
  for (const limit of [f.min, f.max]) {
    const check = f.type === 'int' ? SIGNED : DEFAULT_CHECK[f.type]!
    if (limit !== undefined && !check[0].test(limit)) throw new FieldSpecError(`${at}: sınır "${limit}" uygun değil (${check[1]})`)
  }
  if (f.min !== undefined && f.max !== undefined && compareDecimals(f.min, f.max) > 0)
    throw new FieldSpecError(`${at}: en az değer en çok değerden büyük olamaz`)
}

function checkReadOnly(at: string, f: Field): void {
  if (!f.readOnly) return
  if (['number', 'code', 'secret'].includes(f.type)) throw new FieldSpecError(`${at}: ${f.type} alanı salt okunur işaretlenmez`)
  if (f.required) throw new FieldSpecError(`${at}: salt okunur alan zorunlu olamaz (kullanıcı dolduramaz)`)
  if (f.copyFrom) throw new FieldSpecError(`${at}: salt okunur alan bağlı kayıttan kopyalanmaz; bağlı bilgi (lookups) kullanın`)
  if (f.default === 'today' || f.default === ME) throw new FieldSpecError(`${at}: salt okunur alanın varsayılanı sabit bir değer olmalı`)
}

/** Görünürlük koşulu formda doldurulan, kendisi koşulsuz bir seçim ya da evet/hayır alanına bakar. */
function checkShowWhen(fields: readonly Field[]): void {
  for (const f of fields) {
    if (!f.showWhen) continue
    const at = `"${f.name}" görünürlüğü`
    const { field, values, required } = f.showWhen
    const by = fields.find((x) => x.name === field)
    if (!by || by === f) throw new FieldSpecError(`${at}: "${field}" alanı yok`)
    if (by.type !== 'select' && by.type !== 'bool') throw new FieldSpecError(`${at}: "${field}" seçim listesi ya da evet/hayır alanı olmalı`)
    if (by.showWhen || by.readOnly) throw new FieldSpecError(`${at}: "${field}" her zaman görünen ve formda doldurulan bir alan olmalı`)
    if (f.type === 'code' || f.type === 'number') throw new FieldSpecError(`${at}: ${f.type} alanı gizlenemez`)
    if (f.required) throw new FieldSpecError(`${at}: koşullu alan her zaman zorunlu olamaz; "göründüğünde zorunlu" kullanın`)
    if (f.copyFrom) throw new FieldSpecError(`${at}: bağlı kayıttan gelen alan gizlenemez`)
    if (required && (f.type === 'bool' || f.readOnly)) throw new FieldSpecError(`${at}: bu alan zorunlu tutulamaz`)
    if (!values.length) throw new FieldSpecError(`${at}: en az bir değer seçin`)
    const bad = values.find((v) => valueProblem(by, v))
    if (bad !== undefined) throw new FieldSpecError(`${at}: "${field}" alanında "${bad}" değeri yok`)
  }
}

/** Alanın izni: `read-cost`. İzin adı verilen alanları birlikte açar. */
export const fieldAction = (permission: string) => `read-${permission}`

/** İzne bağlı alan kural, başlık ve hesapta kullanılmaz; boş kalması kullanıcıyı engellemez. */
function checkPermission(fields: readonly Field[]): void {
  for (const f of fields) {
    if (!f.permission) continue
    const at = `"${f.name}" izni`
    if (!KEBAB.test(f.permission) || f.permission.length > 30) throw new FieldSpecError(`${at}: ad küçük harf ve tire olmalı (örnek: cost)`)
    if (f.permission === 'all') throw new FieldSpecError(`${at}: "all" adı "tümünü görme" iznine ayrılmış`)
    if (['code', 'number', 'secret', 'bool'].includes(f.type))
      throw new FieldSpecError(`${at}: ${f.type} alanı izne bağlanamaz${f.type === 'secret' ? ' (gizli alanın kendi izni var)' : f.type === 'bool' ? ' (görünmeyen değer "Hayır" sanılır)' : ''}`)
    if (f.required) throw new FieldSpecError(`${at}: zorunlu alan izne bağlanamaz (izni olmayan kayıt açamaz)`)
    if (f.showWhen) throw new FieldSpecError(`${at}: koşullu alan izne bağlanamaz`)
    if (f.default !== undefined && !f.readOnly) throw new FieldSpecError(`${at}: varsayılan değer izni olmayan kullanıcının kaydına yazılmaz; varsayılanı kaldırın`)
    const by = fields.find((x) => x.showWhen?.field === f.name)
    if (by) throw new FieldSpecError(`${at}: "${by.name}" alanının görünürlüğü bu alana bağlı; değer dolaylı görünür`)
    if (fields.some((x) => x.name === 'withheld')) throw new FieldSpecError('"withheld": izne bağlı alanı olan kayıtta bu ad ayrılmış')
  }
  if (fields.some((f) => f.permission) && !fields.some((f) => !f.permission && !['textarea', 'secret'].includes(f.type)))
    throw new FieldSpecError('izne bağlı olmayan en az bir alan gerekli (listede kaydı tanıtan sütun)')
}

/** Oturumdaki kullanıcı varsayılanı ve bildirim alıcısı olabilen alan */
export const isUser = (f: Pick<Field, 'type' | 'target'>) => f.type === 'relation' && f.target?.module === 'base' && f.target.entity === 'user'
export const ME = 'me'

function checkDefault(at: string, f: Field): void {
  if (f.default === undefined) return
  if (f.default === ME && isUser(f)) return
  if (f.type === 'relation' || f.type === 'number' || f.type === 'secret')
    throw new FieldSpecError(`${at}: ${f.type} alanı varsayılan değer almaz${f.type === 'relation' ? ' (kullanıcı bağlantısında yalnızca "me")' : ''}`)
  if (f.type === 'date' && f.default === 'today') return
  const problem = valueProblem(f, f.default)
  if (problem) throw new FieldSpecError(`${at}: varsayılan değer "${f.default}" uygun değil (${problem})`)
}

/** Biçimi seçilmiş metin alanının denetimi */
export const textFormat = (f: Pick<Field, 'type' | 'format'>) => (f.type === 'text' && f.format ? TEXT_FORMATS[f.format as TextFormat] : undefined)

function checkTextFormat(at: string, format: string): TextFormat {
  const found = format.trim()
  if (!Object.hasOwn(TEXT_FORMATS, found)) throw new FieldSpecError(`${at}: biçim ${Object.keys(TEXT_FORMATS).join(', ')} olmalı (örnek: text(email))`)
  return found as TextFormat
}

function checkFormat(at: string, format: string | undefined): SecretFormat {
  const found = SECRET_FORMATS.find((x) => x === format?.trim())
  if (!found) throw new FieldSpecError(`${at}: biçim ${SECRET_FORMATS.join(', ')} olmalı (örnek: secret(tckn))`)
  return found
}

/** Gizli değer olaya, başka modülün komutuna ya da düğme kutusuna taşınmaz; kayıt kimliği taşınır. */
export function refuseSecret(at: string, f: Pick<Field, 'name' | 'type'> | undefined): void {
  if (f?.type === 'secret') throw new FieldSpecError(`${at}: gizli "${f.name}" alanı burada kullanılamaz`)
}

/** İzne bağlı ya da gizli değer, iznin denetlenmediği yere (olay, komut, rapor, düğme kutusu) taşınmaz. */
export function refuseGuarded(at: string, f: Pick<Field, 'name' | 'type' | 'permission'> | undefined): void {
  refuseSecret(at, f)
  if (f?.permission) throw new FieldSpecError(`${at}: izne bağlı "${f.name}" alanı burada kullanılamaz (değer izni olmayana görünür)`)
}
/** Herkese açık alanlar: başlık, süzgeç, rapor ve hesap yalnızca bunlardan seçilir. */
export const openFields = (fields: readonly Field[]) => fields.filter((f) => !f.permission)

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
  /** secret biçimi: tckn, iban, text; text biçimi: email, phone, url, time */
  readonly format?: string
  readonly help?: string
  readonly section?: string
  readonly copyFrom?: string
  readonly readOnly?: boolean
  readonly min?: string
  readonly max?: string
  readonly showWhen?: ShowWhen
  readonly permission?: string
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
    if (!rules.record && type === 'secret')
      throw new FieldSpecError(`${at}: gizli alan yalnızca kayıt türü alanlarında kullanılır`)
    checkLabel(at, input.label)
    checkLabel(`${at} açıklaması`, input.help)
    checkLabel(`${at} bölümü`, input.section)
    const field: Field = {
      name,
      column: columnOf(name),
      type,
      required: input.required === true || type === 'number',
      label: input.label?.trim() || upperFirst(column(name).replace(/_/g, ' ')),
      ...(type === 'select' ? { options: checkOptions(at, input.options) } : {}),
      ...(type === 'relation' ? { target: checkTarget(at, input.target) } : {}),
      ...(type === 'number' ? { pattern: checkPattern(at, input.pattern) } : {}),
      ...(type === 'secret' ? { format: checkFormat(at, input.format) } : {}),
      ...(type === 'text' && input.format?.trim() ? { format: checkTextFormat(at, input.format) } : {}),
      ...(input.help?.trim() ? { help: input.help.trim() } : {}),
      ...(input.section?.trim() ? { section: input.section.trim() } : {}),
      ...(input.default !== undefined ? { default: input.default.trim() } : {}),
      ...(input.copyFrom ? { copyFrom: input.copyFrom.trim() } : {}),
      ...(input.readOnly ? { readOnly: true } : {}),
      ...(input.min?.trim() ? { min: input.min.trim() } : {}),
      ...(input.max?.trim() ? { max: input.max.trim() } : {}),
      ...(input.permission?.trim() ? { permission: input.permission.trim() } : {}),
      ...(input.showWhen
        ? { showWhen: { field: input.showWhen.field, values: [...new Set(input.showWhen.values)], ...(input.showWhen.required ? { required: true } : {}) } }
        : {}),
    }
    const taken = (f: Field) => [f.column, indexColumn(f)]
    if (out.some((f) => taken(f).some((c) => c && taken(field).includes(c))))
      throw new FieldSpecError(`"${name}": kolon adı (${field.column}) başka bir alanla çakışıyor`)
    checkRange(at, field)
    checkReadOnly(at, field)
    checkDefault(at, field)
    out.push(field)
  }
  if (!out.length) throw new FieldSpecError('en az bir alan gerekli')
  if (out.filter((f) => f.type === 'code').length > 1) throw new FieldSpecError('en çok bir code alanı olabilir')
  if (out.filter((f) => f.type === 'number').length > 1) throw new FieldSpecError('en çok bir number alanı olabilir')
  if (out.every((f) => f.type === 'number')) throw new FieldSpecError('numaradan başka en az bir alan gerekli')
  if (!inputFields(out).length) throw new FieldSpecError('formda doldurulan en az bir alan gerekli')
  checkShowWhen(out)
  checkPermission(out)
  return out
}

/** Komut satırındaki alan metnini ham tanımlara çevirir. */
export function parseFields(spec: string, rules: FieldRules = {}): Field[] {
  const inputs = splitFields(spec).map((raw): FieldInput => {
    const { head, arg } = takeArgument(raw)
    const m = /^([^:=!(]+):([a-z]+)(!?)(?:~([^=]*))?(?:=(.+))?$/s.exec(head)
    if (!m) throw new FieldSpecError(`"${raw}": ad:tür[!][~varsayılan][=Etiket] biçiminde olmalı`)
    const [, name = '', type = '', bang, fallback, label] = m
    if (arg !== undefined && !['select', 'relation', 'number', 'secret'].includes(type))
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
      ...((type === 'secret' || type === 'text') && arg !== undefined ? { format: arg } : {}),
    }
  })
  return buildFields(inputs, rules)
}

/** Ayarlarda ve satırlarda oturumdaki kullanıcı varsayılanı, bağlı kayıttan kopyalama, salt okunur ve koşullu alan yoktur. */
export function rejectRecordOnly(fields: readonly Field[]): void {
  const f = fields.find((x) => x.copyFrom || (x.default === ME && isUser(x)))
  const special = fields.find((x) => x.readOnly || x.showWhen || x.permission)
  if (special) throw new FieldSpecError(`"${special.name}": ${special.readOnly ? 'salt okunur' : special.showWhen ? 'koşullu' : 'izne bağlı'} alan yalnızca kaydın başlık alanlarında kullanılır`)
  if (f) throw new FieldSpecError(`"${f.name}": ${f.copyFrom ? 'bağlı kayıttan kopyalama' : '"me" varsayılanı'} yalnızca kaydın başlık alanlarında kullanılır`)
}

/** Kullanıcının girdiği alanlar: belge numarası ve salt okunur alanlar sistemden gelir. */
export const inputFields = (fields: readonly Field[]) => fields.filter((f) => f.type !== 'number' && !f.readOnly)
/** Listede bağlantı olan alan: number, yoksa code, yoksa ilk metin alanı. */
export const keyField = (fields: readonly Field[]) =>
  fields.find((f) => f.type === 'number') ??
  fields.find((f) => f.type === 'code') ??
  openFields(fields).find((f) => f.type === 'text')
/** Kayıt başlığı: name adlı metin alanı, yoksa ilk metin alanı, yoksa anahtar. */
export const titleField = (fields: readonly Field[]) =>
  openFields(fields).find((f) => f.type === 'text' && f.name === 'name') ??
  openFields(fields).find((f) => f.type === 'text' && f !== keyField(fields)) ??
  keyField(fields)

// --- Tür eşlemesi -----------------------------------------------------------------------------

/** SQLite kolon tanımı (Bölüm 7.3 taşınabilir türler: TEXT, INTEGER). */
export function sqlColumn(f: Field): string {
  switch (f.type) {
    case 'text':
    case 'code':
    case 'textarea':
    case 'secret':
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

/** Gizli alanın tam eşitlik araması için kör indeks kolonu; serbest metin aranmaz. */
export const indexColumn = (f: Field) => (f.type === 'secret' && f.format !== 'text' ? `${f.column}_index` : undefined)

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

export const isTextual = (f: Field) => f.type === 'text' || f.type === 'code' || f.type === 'textarea' || f.type === 'secret'
export const isNumeric = (f: Pick<Field, 'type'>) => f.type === 'int' || f.type === 'decimal' || f.type === 'money'
