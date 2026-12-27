// i18n:off — ölçüm adları
import { AsyncResource } from 'node:async_hooks'
import { SYSTEM_PRINCIPAL, type IdGenerator, type Principal } from '@atlas/kernel'
import type { ExecutionContext, Logger } from '@atlas/core-kernel'
import type { TransactionManager, UnitOfWork } from '@atlas/core-data'
import type { CommandBus, ConsumerContext, EventEnvelope, QueryBus } from '@atlas/sdk'
import type { Counter, Metrics } from '@atlas/core-observability'
import type { EventRegistry, SubscriberEntry } from './event-registry.ts'
import type { OutboxPurgeResult, OutboxRecord, OutboxStore } from './outbox-store.ts'

export interface OutboxDispatcherOptions {
  store: OutboxStore
  events: EventRegistry
  tx: TransactionManager
  context: ExecutionContext
  commands: CommandBus
  queries: QueryBus
  ids: IdGenerator
  logger: Logger
  /** Polling aralığı (PDF 6.5: ≈250–1000 ms). */
  pollIntervalMs?: number
  batchSize?: number
  /** Claim kirası; süresi dolan 'processing' olay yeniden talep edilebilir. */
  leaseMs?: number
  /** Bu deneme sayısına ulaşan olay dead-letter'a taşınır. */
  maxAttempts?: number
  /** Üstel geri çekilme: base · 2^(deneme-1), en fazla max. */
  backoffBaseMs?: number
  backoffMaxMs?: number
  /** Dead-letter operatör uyarısı (PDF 6.4, 8.14). Varsayılan: error logu. */
  onDeadLetter?: (record: OutboxRecord, error: string) => void
  metrics?: Metrics
  /**
   * Saklama süresi temizliği. Verilirse dispatcher en çok `intervalMs`'de bir
   * `purge()` çalıştırır (scheduler Aşama 6'da devralana kadar).
   */
  retention?: { doneMs: number; inboxMs: number; intervalMs: number }
}

export interface DispatchResult {
  readonly claimed: number
  readonly delivered: number
  readonly retried: number
  readonly dead: number
}

export type DeliveryOutcome = 'delivered' | 'duplicate'

/**
 * Outbox dispatcher (PDF 6.2, 6.4, 6.5): claim → teslim → işaretle.
 *
 * - Teslimat en az bir kez; her tüketici teslimatı, core_inbox kaydıyla
 *   birlikte tek Unit of Work'te çalışır. Inbox'ta olan olay tekrar işlenmez.
 * - Aynı aggregate'in olayları seq sırasıyla (claim sorgusu sağlar).
 * - Başarısız teslimat üstel geri çekilmeyle yeniden denenir; azami
 *   denemeden sonra dead-letter ve operatör uyarısı.
 * - Uyanma: polling + commit sonrası süreç içi bildirim.
 */
export class OutboxDispatcher {
  readonly #o: Required<Omit<OutboxDispatcherOptions, 'onDeadLetter' | 'metrics' | 'retention'>> &
    Pick<OutboxDispatcherOptions, 'onDeadLetter' | 'retention'>
  readonly #logger: Logger
  readonly #outcomes: Counter | undefined
  readonly #deliveries: Counter | undefined
  #timer: ReturnType<typeof setTimeout> | undefined
  #running: Promise<void> | undefined
  #again = false
  #started = false
  #unsubscribe: (() => void) | undefined
  #lastPurgeAt: number | undefined
  /** Dispatcher döngüsü, istek bağlamlarını devralmasın diye start() anındaki (boş) bağlama bağlanır. */
  #tick: () => void = () => {}

  constructor(options: OutboxDispatcherOptions) {
    this.#o = {
      pollIntervalMs: 500,
      batchSize: 20,
      leaseMs: 30_000,
      maxAttempts: 8,
      backoffBaseMs: 1_000,
      backoffMaxMs: 60 * 60_000,
      ...options,
    }
    this.#logger = options.logger.child({ component: 'outbox' })
    this.#outcomes = options.metrics?.counter('atlas_outbox_events_total', 'İşlenen outbox olayları (sonuca göre)')
    this.#deliveries = options.metrics?.counter('atlas_outbox_deliveries_total', 'Tüketici teslimatları (tüketici ve sonuca göre)')
  }

  get started(): boolean {
    return this.#started
  }

  start(): void {
    if (this.#started) return
    this.#started = true
    this.#tick = AsyncResource.bind(() => this.#trigger())
    this.#unsubscribe = this.#o.tx.onOutboxCommitted(() => this.wake())
    this.#schedule(0)
    this.#logger.info('outbox dispatcher başladı', { pollIntervalMs: this.#o.pollIntervalMs })
  }

  /** Yeni partiyi beklemeden bitirir; süren teslimatın tamamlanmasını bekler. */
  async stop(): Promise<void> {
    if (!this.#started) return
    this.#started = false
    this.#unsubscribe?.()
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = undefined
    await this.#running
    this.#logger.info('outbox dispatcher durdu')
  }

  /** Commit sonrası çağrılır: polling aralığını beklemeden bir tur çalıştırır. */
  wake(): void {
    if (!this.#started) return
    this.#schedule(0)
  }

  /** Tek tur: kirası dolanları kurtar, bir parti talep et, teslim et. */
  async runOnce(): Promise<DispatchResult> {
    const now = this.#o.context.now()
    const recovered = await this.#o.store.recoverExpired(now)
    if (recovered > 0) this.#logger.warn('kirası dolan olaylar yeniden kuyruğa alındı', { count: recovered })
    const records = await this.#o.store.claim(now, this.#o.leaseMs, this.#o.batchSize)
    let delivered = 0
    let retried = 0
    let dead = 0
    for (const record of records) {
      const outcome = await this.#process(record)
      this.#outcomes?.inc({ outcome })
      if (outcome === 'done') delivered++
      else if (outcome === 'retry') retried++
      else dead++
    }
    return { claimed: records.length, delivered, retried, dead }
  }

  /** Saklama süresi dolan outbox ve inbox kayıtlarını siler (atlas outbox:purge). */
  async purge(retention: { doneMs: number; inboxMs: number } | undefined = this.#o.retention): Promise<OutboxPurgeResult> {
    if (!retention) return { outbox: 0, inbox: 0, idempotency: 0 }
    const now = this.#o.context.now().getTime()
    const result = await this.#o.store.purge({
      doneBefore: new Date(now - retention.doneMs),
      inboxBefore: new Date(now - retention.inboxMs),
    })
    this.#lastPurgeAt = now
    if (result.outbox > 0 || result.inbox > 0 || result.idempotency > 0) this.#logger.info('outbox/inbox saklama temizliği', { ...result })
    return result
  }

  async #purgeIfDue(): Promise<void> {
    const retention = this.#o.retention
    if (!retention) return
    const now = this.#o.context.now().getTime()
    if (this.#lastPurgeAt !== undefined && now - this.#lastPurgeAt < retention.intervalMs) return
    try {
      await this.purge(retention)
    } catch (error) {
      this.#lastPurgeAt = now
      this.#logger.error('outbox saklama temizliği başarısız', { error })
    }
  }

  /** Teslim edilebilir olay kalmayana kadar tur çalıştırır (test ve console için). */
  async drain(maxRounds = 100): Promise<DispatchResult> {
    const total = { claimed: 0, delivered: 0, retried: 0, dead: 0 }
    for (let i = 0; i < maxRounds; i++) {
      const r = await this.runOnce()
      total.claimed += r.claimed
      total.delivered += r.delivered
      total.retried += r.retried
      total.dead += r.dead
      if (r.claimed > 0) continue
      // Arka plan turu bir kayıt almış olabilir: o da bitmeden kuyruk boş sayılmaz
      if (!this.#running) break
      await this.#running
    }
    return total
  }

  /** Üstel geri çekilme süresi (ms). */
  backoffMs(attempt: number): number {
    return Math.min(this.#o.backoffMaxMs, this.#o.backoffBaseMs * 2 ** Math.max(0, attempt - 1))
  }

  #schedule(delayMs: number): void {
    if (!this.#started) return
    if (this.#running) {
      this.#again = true
      return
    }
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = setTimeout(this.#tick, delayMs)
    this.#timer.unref?.()
  }

  #trigger(): void {
    this.#timer = undefined
    if (!this.#started || this.#running) return
    this.#running = (async () => {
      try {
        let result: DispatchResult
        do {
          this.#again = false
          result = await this.runOnce()
        } while (this.#started && (this.#again || result.claimed >= this.#o.batchSize))
        if (this.#started) await this.#purgeIfDue()
      } catch (error) {
        this.#logger.error('outbox turu başarısız', { error })
      } finally {
        this.#running = undefined
        this.#schedule(this.#again ? 0 : this.#o.pollIntervalMs)
      }
    })()
  }

  async #process(record: OutboxRecord): Promise<'done' | 'retry' | 'dead'> {
    const subscribers = this.#o.events.subscribersFor(record.name)
    let failure: { consumer: string; error: unknown } | undefined
    for (const subscriber of subscribers) {
      try {
        const result = await this.deliver(subscriber, record)
        this.#deliveries?.inc({ consumer: subscriber.name, outcome: result })
      } catch (error) {
        this.#deliveries?.inc({ consumer: subscriber.name, outcome: 'failed' })
        // Diğer tüketiciler etkilenmez; başarılı olanlar yeniden denemede inbox sayesinde atlanır.
        failure ??= { consumer: subscriber.name, error }
        this.#logger.warn('olay teslimatı başarısız', {
          eventId: record.id,
          event: record.name,
          consumer: subscriber.name,
          attempt: record.attempts,
          error,
        })
      }
    }
    const now = this.#o.context.now()
    if (!failure) {
      await this.#o.store.markDone(record.id, now)
      return 'done'
    }
    const message = `${failure.consumer}: ${failure.error instanceof Error ? failure.error.message : String(failure.error)}`
    if (record.attempts >= this.#o.maxAttempts) {
      await this.#o.store.markDead(record.id, now, message)
      if (this.#o.onDeadLetter) this.#o.onDeadLetter(record, message)
      else {
        this.#logger.error('olay dead-letter’a taşındı; operatör müdahalesi gerekli', {
          alert: 'outbox.dead-letter',
          eventId: record.id,
          event: record.name,
          attempts: record.attempts,
          lastError: message,
        })
      }
      return 'dead'
    }
    await this.#o.store.markRetry(record.id, new Date(now.getTime() + this.backoffMs(record.attempts)), message)
    return 'retry'
  }

  /**
   * Tek tüketiciye teslim: zarftaki company ve actor bilgisiyle Execution
   * Context kurulur (PDF 3.8), inbox kaydı ile handler aynı transaction'dadır.
   */
  async deliver(subscriber: SubscriberEntry, record: OutboxRecord): Promise<DeliveryOutcome> {
    const { context, tx } = this.#o
    const envelope: EventEnvelope<unknown> = Object.freeze({
      eventId: record.id,
      name: record.name,
      type: record.type,
      version: record.version,
      occurredAt: record.occurredAt,
      companyId: record.companyId,
      actorId: record.actorId,
      aggregateId: record.aggregateId,
      seq: record.seq,
      correlationId: record.correlationId,
      causationId: record.causationId,
      payload: record.payload,
      attempt: record.attempts,
    })
    return context.run(
      {
        correlationId: record.correlationId,
        companyId: record.companyId ?? undefined,
        principal: workerPrincipal(record.actorId),
      },
      () =>
        tx.transaction(async (uow) => {
          const inserted = (await uow.connection.run(
            `INSERT INTO core_inbox (consumer, event_id, processed_at) VALUES (?, ?, ?)
             ON CONFLICT (consumer, event_id) DO NOTHING`,
            [subscriber.name, record.id, context.now().toISOString()]
          )).changes
          if (inserted === 0) {
            this.#logger.debug('tekrar teslimat atlandı (inbox)', { eventId: record.id, consumer: subscriber.name })
            return 'duplicate' as const
          }
          await subscriber.handle(envelope, this.#consumerContext(subscriber, record, uow))
          return 'delivered' as const
        })
    )
  }

  #consumerContext(subscriber: SubscriberEntry, record: OutboxRecord, uow: UnitOfWork): ConsumerContext {
    const { context, events, ids } = this.#o
    return {
      correlationId: record.correlationId,
      companyId: record.companyId ?? undefined,
      now: () => context.now(),
      newId: () => ids.next(),
      publish: (event, payload, options) => {
        const validated = events.preparePublish(subscriber.owner, event, payload)
        uow.recordEvent({
          name: event.name,
          payload: validated,
          causationId: record.id,
          ...(options?.aggregateId ? { aggregateId: options.aggregateId } : {}),
        })
      },
      commands: this.#o.commands,
      queries: this.#o.queries,
    }
  }
}

/**
 * Tüketici sistem adına, olayı başlatan aktör namına çalışır (onBehalfOf);
 * böylece zincirdeki yeni olaylar ve audit aynı aktörü taşır.
 */
function workerPrincipal(actorId: string | null): Principal {
  return actorId ? Object.freeze({ ...SYSTEM_PRINCIPAL, onBehalfOf: actorId }) : SYSTEM_PRINCIPAL
}
