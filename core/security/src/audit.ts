import { createHash } from 'node:crypto'
import type { IdGenerator } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'

export type AuditOutcome = 'success' | 'denied' | 'failed'

export interface AuditEntryInput {
  readonly action: string
  readonly outcome: AuditOutcome
  readonly resourceType?: string
  readonly resourceId?: string
  readonly reason?: string
  readonly changes?: unknown
}

export interface AuditRecord {
  readonly seq: number
  readonly id: string
  readonly occurredAt: string
  readonly companyId: string | null
  readonly actorId: string | null
  readonly authMethod: string | null
  readonly action: string
  readonly resourceType: string | null
  readonly resourceId: string | null
  readonly outcome: AuditOutcome
  readonly reason: string | null
  readonly ip: string | null
  readonly userAgent: string | null
  readonly correlationId: string | null
  readonly changes: unknown
}

export interface AuditSearchFilter {
  readonly companyId?: string
  readonly actorId?: string
  /** Eylem adının başı. */
  readonly action?: string
  readonly resourceType?: string
  readonly resourceId?: string
  readonly outcome?: AuditOutcome
  /** YYYY-AA-GG, dahil (UTC). */
  readonly from?: string
  /** YYYY-AA-GG, dahil (UTC). */
  readonly to?: string
  readonly limit?: number
  readonly offset?: number
}

export interface AuditVerifyResult {
  readonly checked: number
  /** Zincirin ilk bozulduğu kaydın seq'i; sağlamsa null. */
  readonly brokenAt: number | null
}

export interface AuditServiceOptions {
  tx: TransactionManager
  context: ExecutionContext
  ids: IdGenerator
  /** Redakte edilecek alan adları (düzenli ifade). Varsayılan: parola, token, sır, anahtar, IBAN, kart, TCKN. */
  redact?: RegExp
}

const GENESIS = '0'.repeat(64)
const DEFAULT_REDACT =
  /pass(word)?|parola|şifre|secret|token|api[-_]?key|private[-_]?key|iban|card|kart|cvv|tckn|vkn|kimlik|national[-_]?id|identity[-_]?n|account[-_]?no/i
const MAX_CHANGES = 16_000

interface Row {
  seq: number
  id: string
  occurred_at: string
  company_id: string | null
  actor_id: string | null
  auth_method: string | null
  action: string
  resource_type: string | null
  resource_id: string | null
  outcome: AuditOutcome
  reason: string | null
  ip: string | null
  user_agent: string | null
  correlation_id: string | null
  changes: string | null
  prev_hash: string
  hash: string
}

const FIELDS = [
  'id',
  'occurred_at',
  'company_id',
  'actor_id',
  'auth_method',
  'action',
  'resource_type',
  'resource_id',
  'outcome',
  'reason',
  'ip',
  'user_agent',
  'correlation_id',
  'changes',
] as const

function chainHash(prev: string, row: Pick<Row, (typeof FIELDS)[number]>): string {
  return createHash('sha256')
    .update(prev)
    .update('\n')
    .update(JSON.stringify(FIELDS.map((f) => row[f] ?? null)))
    .digest('hex')
}

/**
 * Audit servisi (PDF 8.11): core_audit_log'a append-only yazar ve her kaydı bir öncekinin
 * özetine bağlar (hash zinciri). Aktif yazma transaction'ı varsa ona katılır; böylece kritik
 * işlem ile audit kaydı birlikte commit edilir, audit yazılamazsa işlem de başarısız olur.
 */
export class AuditService {
  readonly #o: AuditServiceOptions
  readonly #redact: RegExp

  constructor(options: AuditServiceOptions) {
    this.#o = options
    this.#redact = options.redact ?? DEFAULT_REDACT
  }

  async record(entry: AuditEntryInput): Promise<void> {
    const write = async () => {
      const uow = this.#o.tx.requireWritable()
      const state = this.#o.context.current()
      const last = await uow.connection.get<{ hash: string }>(
        'SELECT hash FROM core_audit_log ORDER BY seq DESC LIMIT 1'
      )
      const prev = last?.hash ?? GENESIS
      const changes = entry.changes === undefined ? null : this.#serialize(entry.changes)
      const row = {
        id: this.#o.ids.next(),
        occurred_at: this.#o.context.now().toISOString(),
        company_id: state?.companyId ?? null,
        actor_id: state?.principal?.id ?? null,
        auth_method: state?.principal?.authMethod ?? null,
        action: entry.action,
        resource_type: entry.resourceType ?? null,
        resource_id: entry.resourceId ?? null,
        outcome: entry.outcome,
        reason: entry.reason ? entry.reason.slice(0, 500) : null,
        ip: state?.client?.ip ?? null,
        user_agent: state?.client?.userAgent ?? null,
        correlation_id: state?.correlationId ?? null,
        changes,
      }
      await uow.connection.run(
        `INSERT INTO core_audit_log (${FIELDS.join(', ')}, prev_hash, hash) VALUES (${FIELDS.map(() => '?').join(', ')}, ?, ?)`,
        [...FIELDS.map((f) => row[f]), prev, chainHash(prev, row)]
      )
    }
    const active = this.#o.tx.current()
    if (active && !active.readOnly) return write()
    return this.#o.tx.transaction(write)
  }

  /** Hash zincirini baştan sona doğrular (atlas audit:verify). */
  async verify(batch = 1000): Promise<AuditVerifyResult> {
    const conn = this.#o.tx.connectionForRead()
    let prev = GENESIS
    let after = 0
    let checked = 0
    for (;;) {
      const rows = await conn.all<Row>('SELECT * FROM core_audit_log WHERE seq > ? ORDER BY seq LIMIT ?', [
        after,
        batch,
      ])
      for (const row of rows) {
        if (row.prev_hash !== prev || chainHash(prev, row) !== row.hash) return { checked, brokenAt: row.seq }
        prev = row.hash
        checked++
      }
      if (rows.length < batch) return { checked, brokenAt: null }
      after = rows[rows.length - 1]!.seq
    }
  }

  /** Yönetim ekranı araması (en yeni önce); kullanıcı, tarih, eylem ve kayıt filtresiyle. */
  async search(filter: AuditSearchFilter = {}): Promise<{ entries: AuditRecord[]; hasMore: boolean }> {
    const where: string[] = []
    const params: string[] = []
    const eq = (col: string, value: string | undefined) => {
      if (value) {
        where.push(`${col} = ?`)
        params.push(value)
      }
    }
    eq('company_id', filter.companyId)
    eq('actor_id', filter.actorId)
    eq('resource_type', filter.resourceType)
    eq('resource_id', filter.resourceId)
    eq('outcome', filter.outcome)
    if (filter.action) {
      where.push("action LIKE ? ESCAPE '\\'")
      params.push(`${filter.action.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
    }
    if (filter.from && /^\d{4}-\d{2}-\d{2}$/.test(filter.from)) {
      where.push('occurred_at >= ?')
      params.push(`${filter.from}T00:00:00.000Z`)
    }
    if (filter.to && /^\d{4}-\d{2}-\d{2}$/.test(filter.to)) {
      where.push('occurred_at <= ?')
      params.push(`${filter.to}T23:59:59.999Z`)
    }
    const limit = Math.min(Math.max(1, Math.trunc(filter.limit ?? 50)), 500)
    const offset = Math.max(0, Math.trunc(filter.offset ?? 0))
    const rows = await this.#o.tx
      .connectionForRead()
      .all<Row>(
        `SELECT * FROM core_audit_log ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY seq DESC LIMIT ${limit + 1} OFFSET ${offset}`,
        params
      )
    return { entries: rows.slice(0, limit).map((r) => this.#toRecord(r)), hasMore: rows.length > limit }
  }

  /** Bir kaynağın audit geçmişi (en yeni önce). */
  async history(
    filter: { resourceType?: string; resourceId?: string; companyId?: string; limit?: number } = {}
  ): Promise<AuditRecord[]> {
    const where: string[] = []
    const params: string[] = []
    if (filter.resourceType) {
      where.push('resource_type = ?')
      params.push(filter.resourceType)
    }
    if (filter.resourceId) {
      where.push('resource_id = ?')
      params.push(filter.resourceId)
    }
    if (filter.companyId) {
      where.push('company_id = ?')
      params.push(filter.companyId)
    }
    const limit = Math.min(Math.max(1, Math.trunc(filter.limit ?? 50)), 500)
    const rows = await this.#o.tx
      .connectionForRead()
      .all<Row>(
        `SELECT * FROM core_audit_log ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY seq DESC LIMIT ${limit}`,
        params
      )
    return rows.map((r) => this.#toRecord(r))
  }

  #toRecord(r: Row): AuditRecord {
    return {
      seq: r.seq,
      id: r.id,
      occurredAt: r.occurred_at,
      companyId: r.company_id,
      actorId: r.actor_id,
      authMethod: r.auth_method,
      action: r.action,
      resourceType: r.resource_type,
      resourceId: r.resource_id,
      outcome: r.outcome,
      reason: r.reason,
      ip: r.ip,
      userAgent: r.user_agent,
      correlationId: r.correlation_id,
      changes: r.changes === null ? null : (JSON.parse(r.changes) as unknown),
    }
  }

  #serialize(changes: unknown): string {
    const json = JSON.stringify(this.#scrub(changes, 0)) ?? 'null'
    return json.length > MAX_CHANGES ? JSON.stringify({ truncated: true, size: json.length }) : json
  }

  #scrub(value: unknown, depth: number): unknown {
    if (depth > 8) return '[derin]'
    if (Array.isArray(value)) return value.map((v) => this.#scrub(v, depth + 1))
    if (value && typeof value === 'object') {
      if (value instanceof Date) return value.toISOString()
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([k, v]) => [
          k,
          this.#redact.test(k) ? '[redakte]' : this.#scrub(v, depth + 1),
        ])
      )
    }
    return typeof value === 'bigint' ? value.toString() : value
  }
}
