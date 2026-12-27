import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'
import type { ParameterAccess, ParameterDefinitionInput, ParameterType } from '@atlas/sdk'

const KEY = /^[a-z][a-z0-9_-]*\.[a-z0-9][a-z0-9_.-]{0,95}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const TYPES: readonly ParameterType[] = ['integer', 'ratio', 'money', 'text', 'boolean', 'json']

export interface ParameterDefinition {
  readonly owner: string
  readonly key: string
  readonly type: ParameterType
  readonly label: string
  readonly perCompany: boolean
  readonly defaults: ReadonlyArray<{ from: string; value: unknown }>
}

export interface ParameterVersion {
  readonly source: 'default' | 'platform' | 'company'
  readonly from: string
  readonly value: unknown
  readonly note: string | null
}

function validDate(date: string): boolean {
  if (!DATE.test(date)) return false
  const d = new Date(`${date}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(date)
}

/** Değeri parametre türüne göre doğrular (float yasak: oran pay/payda, para küçük birim). */
export function validateParameterValue(type: ParameterType, value: unknown, key: string): void {
  const fail = (why: string): never => {
    throw new ValidationError(__('"{key}" değeri geçersiz: {why}', { key, why }))
  }
  switch (type) {
    case 'integer':
      if (!Number.isSafeInteger(value)) fail(__('tam sayı olmalı'))
      break
    case 'ratio': {
      const r = value as { numerator?: unknown; denominator?: unknown }
      if (!r || !Number.isSafeInteger(r.numerator) || !Number.isSafeInteger(r.denominator) || (r.denominator as number) <= 0) {
        fail(__('{ numerator, denominator } tam sayı oranı olmalı'))
      }
      break
    }
    case 'money': {
      const m = value as { amount?: unknown; currency?: unknown }
      if (!m || !Number.isSafeInteger(m.amount) || typeof m.currency !== 'string' || !/^[A-Z]{3}$/.test(m.currency)) {
        fail(__('{ amount (küçük birim), currency } olmalı'))
      }
      break
    }
    case 'text':
      if (typeof value !== 'string' || value.length > 2000) fail(__('en fazla 2000 karakter metin olmalı'))
      break
    case 'boolean':
      if (typeof value !== 'boolean') fail(__('true/false olmalı'))
      break
    case 'json':
      if (JSON.stringify(value) === undefined || JSON.stringify(value).length > 64_000) fail(__('en fazla 64 KB JSON olmalı'))
      break
  }
}

/**
 * Tarihli parametre deposu: değer çözümü şirket → platform → varsayılan sırasıyla, her katmanda
 * `valid_from <= tarih` olan en yeni kayıttır. Kayıtlar silinmez; yeni dönem değeri eklenir
 * (geçmiş belgeler eski değerle yeniden hesaplanabilir).
 */
export class ParameterStore {
  readonly #defs = new Map<string, ParameterDefinition>()
  readonly #tx: TransactionManager
  readonly #context: ExecutionContext
  readonly #timeZone: string

  constructor(options: { tx: TransactionManager; context: ExecutionContext; timeZone?: string }) {
    this.#tx = options.tx
    this.#context = options.context
    this.#timeZone = options.timeZone ?? 'Europe/Istanbul'
  }

  define(owner: string, input: ParameterDefinitionInput): void {
    if (!KEY.test(input.key) || !input.key.startsWith(`${owner}.`)) {
      throw new ValidationError(__('Parametre anahtarı modül önekiyle "<modül>.<ad>" biçiminde olmalı: "{key}" ({owner})', { key: input.key, owner }))
    }
    if (!TYPES.includes(input.type)) throw new ValidationError(__('Geçersiz parametre türü: {type}', { type: input.type }))
    if (this.#defs.has(input.key)) throw new ValidationError(__('Parametre "{key}" zaten tanımlı.', { key: input.key }))
    const defaults = [...(input.defaults ?? [])].sort((a, b) => (a.from < b.from ? -1 : 1))
    for (const d of defaults) {
      if (!validDate(d.from)) throw new ValidationError(__('"{key}" varsayılan tarihi geçersiz: {from}', { key: input.key, from: d.from }))
      validateParameterValue(input.type, d.value, input.key)
    }
    if (new Set(defaults.map((d) => d.from)).size !== defaults.length) throw new ValidationError(__('"{key}" aynı tarihte iki varsayılan içeriyor.', { key: input.key }))
    this.#defs.set(input.key, { owner, key: input.key, type: input.type, label: input.label, perCompany: input.perCompany ?? true, defaults })
  }

  removeOwner(owner: string): void {
    for (const [key, d] of this.#defs) if (d.owner === owner) this.#defs.delete(key)
  }

  definitions(): ParameterDefinition[] {
    return [...this.#defs.values()].map((d) => ({ ...d, label: __(d.label) }))
  }

  async get<T = unknown>(key: string, date?: string): Promise<T | undefined> {
    const def = this.#def(key)
    const on = this.#date(date)
    const companyId = this.#context.current()?.companyId
    const rows = await this.#tx
      .connectionForRead()
      .all<{ company_id: string; value: string }>(
        `SELECT company_id, value FROM core_parameters p
          WHERE key = ? AND company_id IN (?, '') AND valid_from <= ?
            AND valid_from = (SELECT MAX(valid_from) FROM core_parameters q WHERE q.key = p.key AND q.company_id = p.company_id AND q.valid_from <= ?)`,
        [key, def.perCompany ? (companyId ?? '') : '', on, on]
      )
    const row = rows.find((r) => r.company_id !== '' && def.perCompany) ?? rows.find((r) => r.company_id === '')
    if (row) return JSON.parse(row.value) as T
    const fallback = [...def.defaults].reverse().find((d) => d.from <= on)
    return fallback?.value as T | undefined
  }

  async require<T = unknown>(key: string, date?: string): Promise<T> {
    const value = await this.get<T>(key, date)
    if (value === undefined) throw new NotFoundError(__('"{key}" parametresinin {date} tarihinde geçerli değeri yok.', { key, date: this.#date(date) }))
    return value
  }

  /** Yeni dönem değeri ekler (base ayar ekranı ve CLI). companyId '' platform genelidir. */
  async set(key: string, from: string, value: unknown, options: { companyId?: string; note?: string } = {}): Promise<void> {
    const def = this.#def(key)
    if (!validDate(from)) throw new ValidationError(__('Geçerlilik tarihi geçersiz: {from}', { from }))
    validateParameterValue(def.type, value, key)
    const companyId = options.companyId ?? this.#context.current()?.companyId ?? ''
    if (companyId !== '' && !def.perCompany) throw new ValidationError(__('"{key}" yalnızca platform genelinde tanımlanabilir.', { key }))
    await this.#tx.transaction((uow) =>
      uow.connection.run(
        `INSERT INTO core_parameters (company_id, key, valid_from, value, note, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (company_id, key, valid_from) DO UPDATE SET value = excluded.value, note = excluded.note, created_at = excluded.created_at, created_by = excluded.created_by`,
        [companyId, key, from, JSON.stringify(value), options.note ?? null, this.#context.now().toISOString(), this.#context.current()?.principal?.id ?? null]
      )
    )
  }

  /** Bir parametrenin bütün dönem değerleri (varsayılan, platform ve aktif şirket), tarihe göre. */
  async history(key: string): Promise<ParameterVersion[]> {
    const def = this.#def(key)
    const companyId = this.#context.current()?.companyId ?? ''
    const rows = await this.#tx
      .connectionForRead()
      .all<{ company_id: string; valid_from: string; value: string; note: string | null }>(
        "SELECT company_id, valid_from, value, note FROM core_parameters WHERE key = ? AND company_id IN (?, '') ORDER BY valid_from",
        [key, companyId]
      )
    return [
      ...def.defaults.map((d) => ({ source: 'default' as const, from: d.from, value: d.value, note: null })),
      ...rows.map((r) => ({ source: r.company_id === '' ? ('platform' as const) : ('company' as const), from: r.valid_from, value: JSON.parse(r.value) as unknown, note: r.note })),
    ].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  }

  /** Modül adına okuma yüzeyi (başka modülün parametresi de okunabilir: oranlar ortak veridir). */
  access(): ParameterAccess {
    return { get: (key, date) => this.get(key, date), require: (key, date) => this.require(key, date) }
  }

  #def(key: string): ParameterDefinition {
    const def = this.#defs.get(key)
    if (!def) throw new NotFoundError(__('Parametre "{key}" tanımlı değil.', { key }))
    return def
  }

  #date(date: string | undefined): string {
    if (date === undefined) return new Intl.DateTimeFormat('en-CA', { timeZone: this.#timeZone }).format(this.#context.now())
    if (!validDate(date)) throw new ValidationError(__('Geçersiz tarih: {date}', { date }))
    return date
  }
}
