import type { SqlConnection, TransactionManager } from '@atlas/core-data'

export type OutboxStatus = 'pending' | 'processing' | 'done' | 'dead'

/** core_outbox satırının zarf görünümü (PDF 6.3). */
export interface OutboxRecord {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly version: number
  readonly payload: unknown
  readonly companyId: string | null
  readonly actorId: string | null
  readonly aggregateId: string
  readonly seq: number
  readonly correlationId: string
  readonly causationId: string | null
  readonly occurredAt: string
  readonly status: OutboxStatus
  /** Bu claim dahil toplam deneme sayısı. */
  readonly attempts: number
  readonly availableAt: string
  readonly lastError: string | null
}

export interface OutboxStatusSummary {
  readonly pending: number
  readonly processing: number
  readonly done: number
  readonly dead: number
  /** Teslim edilebilir durumda bekleyen en eski olayın gecikmesi (ms). */
  readonly oldestPendingAgeMs: number | null
}

export interface OutboxPurgeResult {
  readonly outbox: number
  readonly inbox: number
  /** Saklama süresi dolan command tekrar koruması kayıtları (core_idempotency). */
  readonly idempotency: number
}

/**
 * Outbox portu (PDF 6.5 Not): dispatcher yalnızca bu arayüzü bilir;
 * PostgreSQL'e geçişte (FOR UPDATE SKIP LOCKED) yalnızca adapter değişir.
 */
export interface OutboxStore {
  /** Kirası (lease) dolmuş 'processing' olayları yeniden 'pending' yapar (çöken işçi). */
  recoverExpired(now: Date): Promise<number>
  /** Atomik olarak bir parti olay talep eder; aynı aggregate'te daha eski bitmemiş olay varsa bekletir. */
  claim(now: Date, leaseMs: number, batch: number): Promise<OutboxRecord[]>
  markDone(id: string, now: Date): Promise<void>
  /** Yeniden denenecek: available_at ileri alınır. */
  markRetry(id: string, availableAt: Date, error: string): Promise<void>
  markDead(id: string, now: Date, error: string): Promise<void>
  /** Operatör: dead/pending olayı yeniden kuyruğa alır, deneme sayacını sıfırlar (atlas outbox:retry). */
  retry(id: string, now: Date): Promise<boolean>
  /** Operatör: olayı elle dead-letter'a taşır (atlas outbox:dead-letter). */
  deadLetter(id: string, now: Date, reason: string): Promise<boolean>
  status(now: Date): Promise<OutboxStatusSummary>
  /**
   * Saklama süresi dolan kayıtları siler: `doneBefore`dan önce teslim edilmiş
   * olaylar ve `inboxBefore`dan önce işlenmiş inbox ve tekrar koruması kayıtları. Bekleyen,
   * işlenen ve dead olaylar ile onlara ait inbox kayıtları korunur (yeniden
   * denemede tekrar işlemeyi önler). Kısa yazma transaction'larıyla partiler hâlinde çalışır.
   */
  purge(options: { doneBefore: Date; inboxBefore: Date; batchSize?: number }): Promise<OutboxPurgeResult>
  list(status: OutboxStatus, limit?: number): Promise<OutboxRecord[]>
}

interface OutboxRow {
  id: string
  event_name: string
  event_type: string
  event_version: number
  payload: string
  company_id: string | null
  actor_id: string | null
  aggregate_id: string
  seq: number
  correlation_id: string
  causation_id: string | null
  occurred_at: string
  status: OutboxStatus
  attempts: number
  available_at: string
  last_error: string | null
}

function toRecord(row: OutboxRow): OutboxRecord {
  return {
    id: row.id,
    name: row.event_name,
    type: row.event_type,
    version: Number(row.event_version),
    payload: JSON.parse(row.payload) as unknown,
    companyId: row.company_id,
    actorId: row.actor_id,
    aggregateId: row.aggregate_id,
    seq: Number(row.seq),
    correlationId: row.correlation_id,
    causationId: row.causation_id,
    occurredAt: row.occurred_at,
    status: row.status,
    attempts: Number(row.attempts),
    availableAt: row.available_at,
    lastError: row.last_error,
  }
}

/** Hata metni veritabanına sınırlı uzunlukta yazılır. */
const MAX_ERROR_LENGTH = 2000

const COLUMNS = `id, event_name, event_type, event_version, payload, company_id, actor_id, aggregate_id, seq,
  correlation_id, causation_id, occurred_at, status, attempts, available_at, last_error`

/**
 * Faz A (SQLite) outbox adapter'ı (PDF 6.5): tek yazar + BEGIN IMMEDIATE ile
 * atomik claim, UPDATE … RETURNING (SQLite ≥ 3.35). Her yazma işlemi
 * TransactionManager üzerinden kısa bir transaction'dır.
 */
export class SqliteOutboxStore implements OutboxStore {
  readonly #tx: TransactionManager

  constructor(options: { tx: TransactionManager }) {
    this.#tx = options.tx
  }

  #write<T>(fn: (connection: SqlConnection) => Promise<T>): Promise<T> {
    return this.#tx.transaction((uow) => fn(uow.connection), { propagation: 'REQUIRED' })
  }

  recoverExpired(now: Date): Promise<number> {
    return this.#write(
      async (c) =>
        (await c.run(
          `UPDATE core_outbox SET status = 'pending', locked_until = NULL
            WHERE status = 'processing' AND locked_until IS NOT NULL AND locked_until <= ?`,
          [now.toISOString()]
        )).changes
    )
  }

  claim(now: Date, leaseMs: number, batch: number): Promise<OutboxRecord[]> {
    const nowIso = now.toISOString()
    const lease = new Date(now.getTime() + leaseMs).toISOString()
    return this.#write(async (c) => {
      const rows = await c.all<OutboxRow>(
        `UPDATE core_outbox
            SET status = 'processing', locked_until = ?, attempts = attempts + 1
          WHERE id IN (
            SELECT id FROM core_outbox o
             WHERE o.status = 'pending' AND o.available_at <= ?
               AND NOT EXISTS (
                 SELECT 1 FROM core_outbox p
                  WHERE p.aggregate_id = o.aggregate_id AND p.seq < o.seq AND p.status <> 'done')
             ORDER BY o.available_at, o.id
             LIMIT ?)
          RETURNING ${COLUMNS}`,
        [lease, nowIso, batch]
      )
      // RETURNING sırası garanti değildir; teslim sırası available_at, id.
      return rows.map(toRecord).sort((a, b) => (a.availableAt === b.availableAt ? (a.id < b.id ? -1 : 1) : a.availableAt < b.availableAt ? -1 : 1))
    })
  }

  async markDone(id: string, now: Date): Promise<void> {
    await this.#write((c) =>
      c.run(
        `UPDATE core_outbox SET status = 'done', processed_at = ?, locked_until = NULL, last_error = NULL WHERE id = ?`,
        [now.toISOString(), id]
      )
    )
  }

  async markRetry(id: string, availableAt: Date, error: string): Promise<void> {
    await this.#write((c) =>
      c.run(
        `UPDATE core_outbox SET status = 'pending', available_at = ?, locked_until = NULL, last_error = ? WHERE id = ?`,
        [availableAt.toISOString(), error.slice(0, MAX_ERROR_LENGTH), id]
      )
    )
  }

  async markDead(id: string, now: Date, error: string): Promise<void> {
    await this.#write((c) =>
      c.run(
        `UPDATE core_outbox SET status = 'dead', processed_at = ?, locked_until = NULL, last_error = ? WHERE id = ?`,
        [now.toISOString(), error.slice(0, MAX_ERROR_LENGTH), id]
      )
    )
  }

  retry(id: string, now: Date): Promise<boolean> {
    return this.#write(
      async (c) =>
        (await c.run(
          `UPDATE core_outbox SET status = 'pending', attempts = 0, available_at = ?, locked_until = NULL, processed_at = NULL
            WHERE id = ? AND status IN ('dead', 'pending')`,
          [now.toISOString(), id]
        )).changes > 0
    )
  }

  deadLetter(id: string, now: Date, reason: string): Promise<boolean> {
    return this.#write(
      async (c) =>
        (await c.run(
          `UPDATE core_outbox SET status = 'dead', processed_at = ?, locked_until = NULL, last_error = ?
            WHERE id = ? AND status = 'pending'`,
          [now.toISOString(), reason.slice(0, MAX_ERROR_LENGTH), id]
        )).changes > 0
    )
  }

  async status(now: Date): Promise<OutboxStatusSummary> {
    const c = this.#tx.connectionForRead()
    const counts = Object.fromEntries(
      (await c.all<{ status: string; n: number }>('SELECT status, COUNT(*) AS n FROM core_outbox GROUP BY status')).map((r) => [
        r.status,
        Number(r.n),
      ])
    )
    const oldest = (await c.get<{ at: string | null }>(
      `SELECT MIN(available_at) AS at FROM core_outbox WHERE status = 'pending' AND available_at <= ?`,
      [now.toISOString()]
    ))?.at
    return {
      pending: counts.pending ?? 0,
      processing: counts.processing ?? 0,
      done: counts.done ?? 0,
      dead: counts.dead ?? 0,
      oldestPendingAgeMs: oldest ? Math.max(0, now.getTime() - Date.parse(oldest)) : null,
    }
  }

  async purge(options: { doneBefore: Date; inboxBefore: Date; batchSize?: number }): Promise<OutboxPurgeResult> {
    const batch = Math.max(1, Math.trunc(options.batchSize ?? 1000))
    const doneBefore = options.doneBefore.toISOString()
    const inboxBefore = options.inboxBefore.toISOString()
    let outbox = 0
    let inbox = 0
    // Her parti ayrı ve kısa bir transaction: yazma kilidi uzun tutulmaz.
    // Her aggregate'in en yüksek seq'li satırı korunur: sıradaki seq MAX(seq)+1'den
    // hesaplandığı için silinirse seq yeniden 1'den başlar ve tüketicilerin sıra güvencesi bozulur.
    for (;;) {
      const n = await this.#write(
        async (c) =>
          (
            await c.run(
              `DELETE FROM core_outbox WHERE id IN (
                 SELECT o.id FROM core_outbox o
                  WHERE o.status = 'done' AND o.processed_at IS NOT NULL AND o.processed_at < ?
                    AND o.seq < (SELECT MAX(m.seq) FROM core_outbox m WHERE m.aggregate_id = o.aggregate_id)
                  LIMIT ?)`,
              [doneBefore, batch]
            )
          ).changes
      )
      outbox += n
      if (n < batch) break
    }
    for (;;) {
      const n = await this.#write(
        async (c) =>
          (
            await c.run(
              `DELETE FROM core_inbox WHERE (consumer, event_id) IN (
                 SELECT i.consumer, i.event_id FROM core_inbox i
                  WHERE i.processed_at < ?
                    AND NOT EXISTS (SELECT 1 FROM core_outbox o WHERE o.id = i.event_id AND o.status <> 'done')
                  LIMIT ?)`,
              [inboxBefore, batch]
            )
          ).changes
      )
      inbox += n
      if (n < batch) break
    }
    // Command tekrar koruması kayıtları inbox ile aynı saklama süresine tabidir.
    let idempotency = 0
    for (;;) {
      const n = await this.#write(
        async (c) =>
          (
            await c.run(
              `DELETE FROM core_idempotency WHERE rowid IN (
                 SELECT rowid FROM core_idempotency WHERE created_at < ? LIMIT ?)`,
              [inboxBefore, batch]
            )
          ).changes
      )
      idempotency += n
      if (n < batch) break
    }
    return { outbox, inbox, idempotency }
  }

  async list(status: OutboxStatus, limit = 50): Promise<OutboxRecord[]> {
    const rows = await this.#tx
      .connectionForRead()
      .all<OutboxRow>(`SELECT ${COLUMNS} FROM core_outbox WHERE status = ? ORDER BY occurred_at, id LIMIT ?`, [status, limit])
    return rows.map(toRecord)
  }
}
