/**
 * Alan tanımı: `ad:tür[!][=Etiket]`, virgülle ayrılır.
 * Örnek: `code:code!=Kod,name:text!=Ad,capacity:decimal=Kapasite,active:bool=Etkin`
 * `!` zorunlu demektir. Tür eşlemesi migration, satır türü, DTO, doğrulama ve form bileşenini belirler.
 */
import { CAMEL, column, upperFirst } from './naming.ts'

export const FIELD_TYPES = ['text', 'code', 'textarea', 'int', 'decimal', 'money', 'date', 'bool'] as const
export type FieldType = (typeof FIELD_TYPES)[number]

export interface Field {
  readonly name: string
  readonly column: string
  readonly type: FieldType
  readonly required: boolean
  readonly label: string
}

/** Her kayıtta bulunan, alan olarak verilemeyecek adlar. */
const RESERVED = new Set(['id', 'companyId', 'version', 'createdAt', 'updatedAt'])

export class FieldSpecError extends Error {}

/** `allow`: komut girdisi gibi kayıt dışı yerlerde kullanılabilecek ayrılmış adlar (örnek: id). */
export function parseFields(spec: string, options: { allow?: readonly string[] } = {}): Field[] {
  const out: Field[] = []
  for (const raw of spec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)) {
    const m = /^([^:=!]+):([a-z]+)(!?)(?:=(.+))?$/.exec(raw)
    if (!m) throw new FieldSpecError(`"${raw}": ad:tür[!][=Etiket] biçiminde olmalı`)
    const [, name = '', type = '', bang, label] = m
    if (!CAMEL.test(name)) throw new FieldSpecError(`"${name}": alan adı camelCase olmalı (örnek: taxNumber)`)
    if (RESERVED.has(name) && !options.allow?.includes(name))
      throw new FieldSpecError(`"${name}": bu ad her kayıtta zaten var`)
    if (!(FIELD_TYPES as readonly string[]).includes(type))
      throw new FieldSpecError(`"${raw}": tür ${FIELD_TYPES.join(', ')} olmalı`)
    if (out.some((f) => f.name === name)) throw new FieldSpecError(`"${name}": iki kez tanımlanmış`)
    out.push({
      name,
      column: column(name),
      type: type as FieldType,
      required: bang === '!',
      label: label?.trim() || upperFirst(column(name).replace(/_/g, ' ')),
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
      // decimal, money, date: ondalık ve tarih metin olarak saklanır (kayan nokta yok)
      return f.required ? `${f.column} TEXT NOT NULL` : `${f.column} TEXT`
  }
}

/** Satır (DB) türü */
export function rowType(f: Field): string {
  if (f.type === 'bool') return 'number'
  if (f.type === 'int') return f.required ? 'number' : 'number | null'
  if (f.type === 'decimal' || f.type === 'money' || f.type === 'date') return f.required ? 'string' : 'string | null'
  return 'string'
}

/** DTO türü */
export function dtoType(f: Field): string {
  if (f.type === 'bool') return 'boolean'
  return rowType(f)
}

/** Komut girdisindeki tür (zorunlu olmayanlar `?` ile) */
export function inputType(f: Field): string {
  if (f.type === 'bool') return 'boolean'
  if (f.type === 'int') return 'number'
  return 'string'
}

export const isTextual = (f: Field) => f.type === 'text' || f.type === 'code' || f.type === 'textarea'
export const isNumeric = (f: Field) => f.type === 'int' || f.type === 'decimal' || f.type === 'money'
