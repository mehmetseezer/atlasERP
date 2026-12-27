import { InfrastructureError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'
import type { AdminSequence, SequenceDefinitionInput, SequenceOptions, SequenceReset } from '@atlas/sdk'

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
    throw new ValidationError(__('Numara şablonu 1-64 karakter olmalı.'))
  }
  const unknown = pattern.replace(TOKEN, '').match(/\{[^}]*\}/)
  if (unknown) throw new ValidationError(__('Numara şablonunda bilinmeyen belirteç: {unknown}', { unknown: unknown[0] }))
  const seqCount = [...pattern.matchAll(TOKEN)].filter((m) => m[1]!.startsWith('SEQ')).length
  if (seqCount !== 1) throw new ValidationError(__('Numara şablonu tam olarak bir {SEQ} belirteci içermeli.'))
}

export function formatSequence(pattern: string, period: Period, value: number): string {
  return pattern.replace(TOKEN, (_m, token: string, width?: string) => {
    if (token === 'YYYY') return period.year
    if (token === 'YY') return period.year.slice(-2)
    if (token === 'MM') return period.month
    return width ? String(value).padStart(Number(width), '0') : String(value)
  })
}

interface OverrideRow {
  readonly pattern: string
  readonly reset: SequenceReset
  readonly pending_pattern: string | null
  readonly pending_reset: SequenceReset | null
  readonly pending_from: string | null
}

function periodStart(period: Period): string {
  return `${period.year}-${period.month}-01`
}

function nextPeriodStart(reset: SequenceReset, period: Period): string {
  if (reset === 'monthly') {
    const m = Number(period.month)
    return m === 12 ? `${Number(period.year) + 1}-01-01` : `${period.year}-${String(m + 1).padStart(2, '0')}-01`
  }
  return `${Number(period.year) + 1}-01-01`
}

/** Dönem için geçerli şablon: bekleyen değişikliğin tarihi geldiyse o, yoksa şirket şablonu, yoksa varsayılan. */
function resolveTemplate(
  def: SequenceDefinition,
  override: OverrideRow | undefined,
  period: Period
): { pattern: string; reset: SequenceReset } {
  if (!override) return { pattern: def.pattern, reset: def.reset }
  if (
    override.pending_from &&
    override.pending_pattern &&
    override.pending_reset &&
    periodStart(period) >= override.pending_from
  ) {
    return { pattern: override.pending_pattern, reset: override.pending_reset }
  }
  return { pattern: override.pattern, reset: override.reset }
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
      throw new ValidationError(__('Numara serisi modül önekiyle başlamalı: "{code}" ({owner})', { code: input.code, owner }))
    }
    validatePattern(input.pattern)
    const reset = input.reset ?? 'yearly'
    if (!RESETS.includes(reset)) throw new ValidationError(__('Geçersiz sıfırlama dönemi: {reset}', { reset }))
    const existing = this.#defs.get(input.code)
    if (existing)
      throw new ValidationError(__('Numara serisi "{code}" zaten "{owner}" tarafından tanımlı.', { code: input.code, owner: existing.owner }))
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
    if (!uow || uow.readOnly)
      throw new InfrastructureError("Belge numarası yalnızca bir yazma transaction'ı içinde alınabilir.")
    const companyId = this.#companyId()
    const period = this.#period(options.date)
    const { pattern, reset } = await this.#effective(code, companyId, period)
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
    const period = this.#period(options.date)
    const { pattern, reset } = await this.#effective(code, companyId, period)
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
    if (!this.#defs.has(code)) throw new NotFoundError(__('Numara serisi "{code}" tanımlı değil.', { code }))
    validatePattern(pattern)
    if (!RESETS.includes(reset)) throw new ValidationError(__('Geçersiz sıfırlama dönemi: {reset}', { reset }))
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

  async #override(companyId: string, code: string): Promise<OverrideRow | undefined> {
    return this.#tx
      .connectionForRead()
      .get<OverrideRow>(
        'SELECT pattern, reset, pending_pattern, pending_reset, pending_from FROM core_sequence_overrides WHERE company_id = ? AND code = ?',
        [companyId, code]
      )
  }

  async #effective(
    code: string,
    companyId: string,
    period: Period
  ): Promise<{ pattern: string; reset: SequenceReset }> {
    const def = this.#defs.get(code)
    if (!def) throw new NotFoundError(__('Numara serisi "{code}" tanımlı değil.', { code }))
    return resolveTemplate(def, await this.#override(companyId, code), period)
  }

  async #lastValue(companyId: string, code: string, reset: SequenceReset, period: Period): Promise<number> {
    const row = await this.#tx
      .connectionForRead()
      .get<{ last_value: number }>(
        'SELECT last_value FROM core_sequences WHERE company_id = ? AND code = ? AND period_key = ?',
        [companyId, code, periodKey(reset, period)]
      )
    return Number(row?.last_value ?? 0)
  }

  /** Yönetim ekranı: bütün seriler, şirkete göre etkin şablon, bekleyen değişiklik ve sayaç. */
  async list(companyId: string, date?: Date | string): Promise<AdminSequence[]> {
    const period = this.#period(date)
    const out: AdminSequence[] = []
    for (const def of [...this.#defs.values()].sort((a, b) => a.code.localeCompare(b.code))) {
      const override = await this.#override(companyId, def.code)
      const { pattern, reset } = resolveTemplate(def, override, period)
      const lastValue = await this.#lastValue(companyId, def.code, reset, period)
      const pendingActive =
        override?.pending_from && override.pending_pattern && periodStart(period) < override.pending_from
      out.push({
        code: def.code,
        owner: def.owner,
        ...(def.label ? { label: __(def.label) } : {}),
        defaultPattern: def.pattern,
        defaultReset: def.reset,
        pattern,
        reset,
        overridden: Boolean(override),
        ...(pendingActive
          ? {
              pending: {
                pattern: override.pending_pattern!,
                reset: override.pending_reset!,
                from: override.pending_from!,
              },
            }
          : {}),
        lastValue,
        preview: formatSequence(pattern, period, lastValue + 1),
      })
    }
    return out
  }

  /**
   * Şirkete özel şablonu değiştirir (base kural 7). Seri bu dönemde kullanılmadıysa hemen
   * geçerli olur; kullanıldıysa bir sonraki dönemin ilk gününden. Hiç sıfırlanmayan ve
   * kullanılmış seri değiştirilemez. Yazma transaction'ı gerektirir.
   */
  async setTemplate(
    companyId: string,
    code: string,
    pattern: string,
    reset: SequenceReset,
    date?: Date | string
  ): Promise<{ appliesFrom: string | null }> {
    const def = this.#defs.get(code)
    if (!def) throw new NotFoundError(__('Numara serisi "{code}" tanımlı değil.', { code }))
    validatePattern(pattern)
    if (!RESETS.includes(reset)) throw new ValidationError(__('Geçersiz sıfırlama dönemi: {reset}', { reset }))
    const uow = this.#tx.requireWritable()
    const period = this.#period(date)
    const override = await this.#override(companyId, code)
    const current = resolveTemplate(def, override, period)
    const used = (await this.#lastValue(companyId, code, current.reset, period)) > 0
    const now = this.#context.now().toISOString()
    if (!used || (current.pattern === pattern && current.reset === reset)) {
      await uow.connection.run(
        `INSERT INTO core_sequence_overrides (company_id, code, pattern, reset, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (company_id, code) DO UPDATE SET pattern = excluded.pattern, reset = excluded.reset,
           pending_pattern = NULL, pending_reset = NULL, pending_from = NULL, updated_at = excluded.updated_at`,
        [companyId, code, pattern, reset, now]
      )
      return { appliesFrom: null }
    }
    if (current.reset === 'never') {
      throw new ValidationError(__('Bu seri hiç sıfırlanmıyor ve kullanılmaya başlandı; şablonu artık değiştirilemez.'))
    }
    const from = nextPeriodStart(current.reset, period)
    await uow.connection.run(
      `INSERT INTO core_sequence_overrides (company_id, code, pattern, reset, updated_at, pending_pattern, pending_reset, pending_from)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (company_id, code) DO UPDATE SET pattern = excluded.pattern, reset = excluded.reset,
         pending_pattern = excluded.pending_pattern, pending_reset = excluded.pending_reset,
         pending_from = excluded.pending_from, updated_at = excluded.updated_at`,
      [companyId, code, current.pattern, current.reset, now, pattern, reset, from]
    )
    return { appliesFrom: from }
  }

  #period(date: Date | string | undefined): Period {
    if (typeof date === 'string') {
      const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(date)
      if (m) return { year: m[1]!, month: m[2]! }
      const parsed = new Date(date)
      if (Number.isNaN(parsed.getTime())) throw new ValidationError(__('Geçersiz belge tarihi: {date}', { date }))
      date = parsed
    }
    const parts = this.#parts.formatToParts(date ?? this.#context.now())
    return {
      year: parts.find((p) => p.type === 'year')!.value,
      month: parts.find((p) => p.type === 'month')!.value,
    }
  }
}
