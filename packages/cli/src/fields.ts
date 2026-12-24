/**
 * Alan tanımı: `ad:tür[!][=Etiket]`, virgülle ayrılır.
 * Örnek: `code:code!=Kod,name:text!=Ad,capacity:decimal=Kapasite,active:bool=Etkin`
 * Seçim listesi seçeneklerini, kayıt bağlantısı hedefini parantez içinde alır:
 * `kind:select(standard=Standart|cold=Soğuk hava)!=Tür,partnerId:relation(contacts.partner)=Cari`
 * `!` zorunlu demektir. Tür eşlemesi migration, satır türü, DTO, doğrulama ve form bileşenini belirler.
 */
import { CAMEL, column, KEBAB, q, upperFirst } from './naming.ts'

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
}

/** Her kayıtta bulunan, alan olarak verilemeyecek adlar. */
const RESERVED = new Set(['id', 'companyId', 'version', 'createdAt', 'updatedAt'])

export class FieldSpecError extends Error {}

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

const OPTION = /^[A-Za-z0-9][A-Za-z0-9_-]{0,29}$/

function parseOptions(raw: string, arg: string | undefined): SelectOption[] {
  const out: SelectOption[] = []
  for (const item of (arg ?? '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)) {
    const [value = '', label] = item.split(/=(.*)/s, 2).map((s) => s.trim())
    if (!OPTION.test(value))
      throw new FieldSpecError(`"${raw}": seçenek değeri "${value}" en çok 30 harf, rakam, - ve _ olmalı`)
    if (out.some((o) => o.value === value))
      throw new FieldSpecError(`"${raw}": "${value}" seçeneği iki kez tanımlanmış`)
    out.push({ value, label: label || value })
  }
  if (out.length < 2)
    throw new FieldSpecError(
      `"${raw}": en az iki seçenek gerekli (örnek: kind:select(standard=Standart|cold=Soğuk)=Tür)`
    )
  return out
}

function parseTarget(raw: string, arg: string | undefined): RelationTarget {
  const parts = (arg ?? '').trim().split('.')
  if (parts.length > 2 || !parts.every((p) => KEBAB.test(p)))
    throw new FieldSpecError(
      `"${raw}": hedef kayıt gerekli (örnek: warehouseId:relation(warehouse) ya da partnerId:relation(contacts.partner))`
    )
  return parts.length === 2 ? { module: parts[0]!, entity: parts[1]! } : { entity: parts[0]! }
}

/** `allow`: komut girdisi gibi kayıt dışı yerlerde kullanılabilecek ayrılmış adlar (örnek: id). */
export function parseFields(spec: string, options: { allow?: readonly string[] } = {}): Field[] {
  const out: Field[] = []
  for (const raw of splitFields(spec)) {
    const { head, arg } = takeArgument(raw)
    const m = /^([^:=!(]+):([a-z]+)(!?)(?:=(.+))?$/s.exec(head)
    if (!m) throw new FieldSpecError(`"${raw}": ad:tür[!][=Etiket] biçiminde olmalı`)
    const [, name = '', type = '', bang, label] = m
    if (!CAMEL.test(name)) throw new FieldSpecError(`"${name}": alan adı camelCase olmalı (örnek: taxNumber)`)
    if (RESERVED.has(name) && !options.allow?.includes(name))
      throw new FieldSpecError(`"${name}": bu ad her kayıtta zaten var`)
    if (!(FIELD_TYPES as readonly string[]).includes(type))
      throw new FieldSpecError(`"${raw}": tür ${FIELD_TYPES.join(', ')} olmalı`)
    if (arg !== undefined && type !== 'select' && type !== 'relation')
      throw new FieldSpecError(`"${raw}": ${type} türü parantez almaz`)
    if (out.some((f) => f.name === name)) throw new FieldSpecError(`"${name}": iki kez tanımlanmış`)
    out.push({
      name,
      column: column(name),
      type: type as FieldType,
      required: bang === '!',
      label: label?.trim() || upperFirst(column(name).replace(/_/g, ' ')),
      ...(type === 'select' ? { options: parseOptions(raw, arg) } : {}),
      ...(type === 'relation' ? { target: parseTarget(raw, arg) } : {}),
    })
  }
  if (!out.length) throw new FieldSpecError('en az bir alan gerekli')
  if (out.filter((f) => f.type === 'code').length > 1) throw new FieldSpecError('en çok bir code alanı olabilir')
  return out
}

/** Listede bağlantı olan alan: code, yoksa ilk metin alanı. */
export const keyField = (fields: readonly Field[]) =>
  fields.find((f) => f.type === 'code') ?? fields.find((f) => f.type === 'text')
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
