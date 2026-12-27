import { ValidationError, type ValidationIssue, __ } from '@atlas/kernel'

/**
 * Şema doğrulamalı yapılandırma (PDF 3.3 adım 1, 3.4). Başlangıçta bir kez
 * okunur, dondurulur; eksik veya hatalı değer başlangıcı durdurur. `secret`
 * işaretli alanlar loglanmaz.
 */
type BaseField<T> = {
  env: string
  default?: T
  secret?: boolean
  optional?: boolean
}
export type StringField = BaseField<string> & { type: 'string' }
export type NumberField = BaseField<number> & { type: 'number'; min?: number; max?: number }
export type BooleanField = BaseField<boolean> & { type: 'boolean' }
export type EnumField<V extends string = string> = BaseField<V> & { type: 'enum'; values: readonly V[] }
export type ConfigField = StringField | NumberField | BooleanField | EnumField

export type ConfigSchema = Record<string, ConfigField>

type FieldValue<F> = F extends EnumField<infer V>
  ? V
  : F extends NumberField
    ? number
    : F extends BooleanField
      ? boolean
      : string

type IsOptional<F> = F extends { optional: true } ? (F extends { default: unknown } ? false : true) : false

export type ConfigValues<S extends ConfigSchema> = {
  readonly [K in keyof S]: IsOptional<S[K]> extends true ? FieldValue<S[K]> | undefined : FieldValue<S[K]>
}

export function defineConfig<const S extends ConfigSchema>(schema: S): S {
  return schema
}

export class ConfigError extends ValidationError {
  override readonly code: string = 'CONFIG_INVALID'
}

export interface LoadedConfig<S extends ConfigSchema> {
  readonly values: ConfigValues<S>
  /** Gizli alanların adları (logger maskelemesi için). */
  readonly secretKeys: ReadonlySet<string>
  /** Loglanabilir görünüm: gizli değerler '***' ile maskelenir. */
  redacted(): Record<string, unknown>
}

export function loadConfig<S extends ConfigSchema>(
  schema: S,
  env: Record<string, string | undefined> = process.env
): LoadedConfig<S> {
  const issues: ValidationIssue[] = []
  const values: Record<string, unknown> = {}
  const secretKeys = new Set<string>()

  for (const [key, field] of Object.entries(schema)) {
    if (field.secret) secretKeys.add(key)
    const raw = env[field.env]
    if (raw === undefined || raw === '') {
      if (field.default !== undefined) values[key] = field.default
      else if (field.optional) values[key] = undefined
      else issues.push({ path: field.env, message: __('zorunlu ortam değişkeni eksik') })
      continue
    }
    const parsed = parseField(field, raw)
    if (parsed.ok) values[key] = parsed.value
    else issues.push({ path: field.env, message: parsed.message })
  }

  if (issues.length > 0) {
    const summary = issues.map((i) => `${i.path}: ${i.message}`).join('; ')
    throw new ConfigError(__('Yapılandırma geçersiz: {summary}', { summary }), issues)
  }

  const frozen = Object.freeze(values) as ConfigValues<S>
  return {
    values: frozen,
    secretKeys,
    redacted: () =>
      Object.fromEntries(Object.entries(values).map(([k, v]) => [k, secretKeys.has(k) ? '***' : v])),
  }
}

function parseField(
  field: ConfigField,
  raw: string
): { ok: true; value: unknown } | { ok: false; message: string } {
  switch (field.type) {
    case 'string':
      return { ok: true, value: raw }
    case 'number': {
      const value = Number(raw)
      if (!Number.isFinite(value)) return { ok: false, message: __('sayı bekleniyor, "{raw}" geldi', { raw }) }
      if (field.min !== undefined && value < field.min) return { ok: false, message: __('en az {min} olmalı', { min: field.min }) }
      if (field.max !== undefined && value > field.max) return { ok: false, message: __('en fazla {max} olmalı', { max: field.max }) }
      return { ok: true, value }
    }
    case 'boolean': {
      const normalized = raw.trim().toLowerCase()
      if (['1', 'true', 'yes', 'on'].includes(normalized)) return { ok: true, value: true }
      if (['0', 'false', 'no', 'off'].includes(normalized)) return { ok: true, value: false }
      return { ok: false, message: __('boolean bekleniyor, "{raw}" geldi', { raw }) }
    }
    case 'enum':
      return field.values.includes(raw)
        ? { ok: true, value: raw }
        : { ok: false, message: __('şunlardan biri olmalı: {values}', { values: field.values.join(', ') }) }
  }
}
