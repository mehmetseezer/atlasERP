import { InfrastructureError, NotFoundError, ValidationError } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'
import type { SequenceDefinitionInput, SequenceOptions, SequenceReset } from '@atlas/sdk'

const RESETS: readonly SequenceReset[] = ['never', 'yearly', 'monthly']
const TOKEN = /\{(YYYY|YY|MM|SEQ(?::(\d{1,2}))?)\}/g

export interface SequenceDefinition {
  readonly owner: string
  readonly code: string
  readonly pattern: string
  readonly reset: SequenceReset
  readonly label?: string
}

export interface SequenceServiceOptions {
  tx: TransactionManager
  context: ExecutionContext
  /** Dönem ve şablon tarihleri bu saat diliminde hesaplanır. Varsayılan: Europe/Istanbul. */
  timeZone?: string
}

interface Period {
  readonly year: string
  readonly month: string
}

/** Şablonu doğrular: tam olarak bir {SEQ} belirteci ve yalnızca bilinen belirteçler. */
export function validatePattern(pattern: string): void {
  if (typeof pattern !== 'string' || pattern.length === 0 || pattern.length > 64) {
    throw new ValidationError('Numara şablonu 1-64 karakter olmalı.')
  }
  const unknown = pattern.replace(TOKEN, '').match(/\{[^}]*\}/)
  if (unknown) throw new ValidationError(`Numara şablonunda bilinmeyen belirteç: ${unknown[0]}`)
  const seqCount = [...pattern.matchAll(TOKEN)].filter((m) => m[1]!.startsWith('SEQ')).length
  if (seqCount !== 1) throw new ValidationError('Numara şablonu tam olarak bir {SEQ} belirteci içermeli.')
}

export function formatSequence(pattern: string, period: Period, value: number): string {
  return pattern.replace(TOKEN, (_m, token: string, width?: string) => {
    if (token === 'YYYY') return period.year
    if (token === 'YY') return period.year.slice(-2)
    if (token === 'MM') return period.month
    return width ? String(value).padStart(Number(width), '0') : String(value)
  })
}

function periodKey(reset: SequenceReset, period: Period): string {
  if (reset === 'yearly') return period.year
  if (reset === 'monthly') return `${period.year}-${period.month}`
  return ''
}

/**
 * Belge numaralandırma (core_sequences). Sayaç, command'ın yazma transaction'ı içinde
 * tek bir UPSERT … RETURNING ile artırılır; transaction geri alınırsa sayaç da geri
 * alınır ve seri boşluksuz kalır. Yazma kilidi (BEGIN IMMEDIATE) eşzamanlı çağrıları sıralar.
 */
export class SequenceService {
  readonly #defs = new Map<string, SequenceDefinition>()
  readonly #tx: TransactionManager
  readonly #context: ExecutionContext
  readonly #parts: Intl.DateTimeFormat

  constructor(options: SequenceServiceOptions) {
    this.#tx = options.tx
    this.#context = options.context
    this.#parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: options.timeZone ?? 'Europe/Istanbul',
      year: 'numeric',
      month: '2-digit',
    })
  }

  define(owner: string, input: SequenceDefinitionInput): void {
    if (!input.code?.startsWith(`${owner}.`)) {
      throw new ValidationError(`Numara serisi modül önekiyle başlamalı: "${input.code}" (${owner})`)
    }
    validatePattern(input.pattern)
    const reset = input.reset ?? 'yearly'
    if (!RESETS.includes(reset)) throw new ValidationError(`Geçersiz sıfırlama dönemi: ${reset}`)
    const existing = this.#defs.get(input.code)
    if (existing) throw new ValidationError(`Numara serisi "${input.code}" zaten "${existing.owner}" tarafından tanımlı.`)
    this.#defs.set(input.code, {
      owner,
      code: input.code,
      pattern: input.pattern,
      reset,
      ...(input.label ? { label: input.label } : {}),
    })
  }

  removeOwner(owner: string): void {
    for (const [code, def] of this.#defs) if (def.owner === owner) this.#defs.delete(code)
  }

  definitions(): SequenceDefinition[] {
    return [...this.#defs.values()]
  }

  /** Kesin numarayı alır. Aktif bir yazma transaction'ı gerektirir. */
  async next(code: string, options: SequenceOptions = {}): Promise<string> {
    const uow = this.#tx.current()
    if (!uow || uow.readOnly) throw new InfrastructureError('Belge numarası yalnızca bir yazma transaction\'ı içinde alınabilir.')
    const companyId = this.#companyId()
    const { pattern, reset } = await this.#effective(code, companyId)
    const period = this.#period(options.date)
    const row = await uow.connection.get<{ last_value: number }>(
      `INSERT INTO core_sequences (company_id, code, period_key, last_value, updated_at)
       VALUES (?, ?, ?, 1, ?)
       ON CONFLICT (company_id, code, period_key)
       DO UPDATE SET last_value = core_sequences.last_value + 1, updated_at = excluded.updated_at
       RETURNING last_value`,
      [companyId, code, periodKey(reset, period), this.#context.now().toISOString()]
    )
    return formatSequence(pattern, period, Number(row!.last_value))
  }

  /** Sıradaki numaranın önizlemesi; sayacı artırmaz. */
  async preview(code: string, options: SequenceOptions = {}): Promise<string> {
    const companyId = this.#companyId()
    const { pattern, reset } = await this.#effective(code, companyId)
    const period = this.#period(options.date)
    const row = await this.#tx
      .connectionForRead()
      .get<{ last_value: number }>(
        'SELECT last_value FROM core_sequences WHERE company_id = ? AND code = ? AND period_key = ?',
        [companyId, code, periodKey(reset, period)]
      )
    return formatSequence(pattern, period, Number(row?.last_value ?? 0) + 1)
  }

  /** Şirkete özel şablon (base modülünün ayar ekranı için). Yazma transaction'ı gerektirir. */
  async setOverride(companyId: string, code: string, pattern: string, reset: SequenceReset): Promise<void> {
    if (!this.#defs.has(code)) throw new NotFoundError(`Numara serisi "${code}" tanımlı değil.`)
    validatePattern(pattern)
    if (!RESETS.includes(reset)) throw new ValidationError(`Geçersiz sıfırlama dönemi: ${reset}`)
    const uow = this.#tx.requireWritable()
    await uow.connection.run(
      `INSERT INTO core_sequence_overrides (company_id, code, pattern, reset, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (company_id, code) DO UPDATE SET pattern = excluded.pattern, reset = excluded.reset, updated_at = excluded.updated_at`,
      [companyId, code, pattern, reset, this.#context.now().toISOString()]
    )
  }

  #companyId(): string {
    return this.#context.current()?.companyId ?? ''
  }

  async #effective(code: string, companyId: string): Promise<{ pattern: string; reset: SequenceReset }> {
    const def = this.#defs.get(code)
    if (!def) throw new NotFoundError(`Numara serisi "${code}" tanımlı değil.`)
    const override = await this.#tx
      .connectionForRead()
      .get<{ pattern: string; reset: SequenceReset }>(
        'SELECT pattern, reset FROM core_sequence_overrides WHERE company_id = ? AND code = ?',
        [companyId, code]
      )
    return override ?? { pattern: def.pattern, reset: def.reset }
  }

  #period(date: Date | string | undefined): Period {
    if (typeof date === 'string') {
      const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(date)
      if (m) return { year: m[1]!, month: m[2]! }
      const parsed = new Date(date)
      if (Number.isNaN(parsed.getTime())) throw new ValidationError(`Geçersiz belge tarihi: ${date}`)
      date = parsed
    }
    const parts = this.#parts.formatToParts(date ?? this.#context.now())
    return {
      year: parts.find((p) => p.type === 'year')!.value,
      month: parts.find((p) => p.type === 'month')!.value,
    }
  }
}
