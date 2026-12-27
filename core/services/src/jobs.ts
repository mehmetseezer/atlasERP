import { AsyncResource } from 'node:async_hooks'
import { InfrastructureError, NotFoundError, SYSTEM_PRINCIPAL, ValidationError, isAtlasError, type IdGenerator, type Principal, __ } from '@atlas/kernel'
import type { ExecutionContext, Logger } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'
import type {
  CommandBus,
  EnqueueOptions,
  FieldCrypto,
  ParameterAccess,
  NotificationAccess,
  CacheAccess,
  SecretAccess,
  JobContext,
  MailAccess,
  JobDefinition,
  JobQueueAccess,
  JobRegistration,
  QueryBus,
  ScheduleRegistration,
} from '@atlas/sdk'
import { nextCronRun, parseCron, type CronExpression } from './cron.ts'

export type JobStatus = 'pending' | 'processing' | 'done' | 'dead'

export interface JobRecord {
  readonly id: string
  readonly name: string
  readonly companyId: string | null
  readonly actorId: string | null
  readonly correlationId: string
  readonly payload: unknown
  readonly status: JobStatus
  readonly attempts: number
  readonly maxAttempts: number
  readonly availableAt: string
  readonly lastError: string | null
  readonly createdAt: string
}

interface JobEntry {
  readonly owner: string
  readonly registration: JobRegistration<unknown>
}

export interface ScheduleEntry extends Required<Omit<ScheduleRegistration, 'job'>> {
  readonly owner: string
  readonly job: JobDefinition<void>
  readonly expr: CronExpression
  /** Ekrandan değişen zamanlama; `cron` yerine her turda okunur. undefined: kapalı. */
  readonly current?: () => Promise<LiveSchedule | undefined>
}

export interface LiveSchedule {
  readonly expr: CronExpression
  /** Zamanlamanın değiştiği an: önceki saatler kaçırılmış çalışma sayılmaz. */
  readonly since?: Date
}

interface Row {
  id: string
  name: string
  company_id: string | null
  actor_id: string | null
  correlation_id: string
  payload: string
  status: JobStatus
  attempts: number
  max_attempts: number
  available_at: string
  last_error: string | null
  created_at: string
}

const toRecord = (r: Row): JobRecord => ({
  id: r.id,
  name: r.name,
  companyId: r.company_id,
  actorId: r.actor_id,
  correlationId: r.correlation_id,
  payload: JSON.parse(r.payload) as unknown,
  status: r.status,
  attempts: r.attempts,
  maxAttempts: r.max_attempts,
  availableAt: r.available_at,
  lastError: r.last_error,
  createdAt: r.created_at,
})

export interface JobQueueOptions {
  tx: TransactionManager
  context: ExecutionContext
  ids: IdGenerator
  /** İş kaydında azami deneme belirtilmemişse. Varsayılan 5. */
  defaultMaxAttempts?: number
}

/**
 * İş kuyruğu (PDF: Queue, core_jobs): iş tanımları, zamanlamalar ve kuyruk tablosu işlemleri.
 * Kuyruğa alma aktif yazma transaction'ına katılır; böylece iş, onu doğuran değişiklikle
 * birlikte commit edilir.
 */
export class JobQueue {
  readonly #jobs = new Map<string, JobEntry>()
  readonly #schedules = new Map<string, ScheduleEntry>()
  readonly #o: JobQueueOptions
  readonly #listeners = new Set<() => void>()

  constructor(options: JobQueueOptions) {
    this.#o = options
  }

  register(owner: string, registration: JobRegistration<unknown>): void {
    const name = registration.job?.name
    if (!name?.startsWith(`${owner}.`)) throw new ValidationError(__('İş adı modül önekiyle başlamalı: "{name}" ({owner})', { name, owner }))
    const existing = this.#jobs.get(name)
    if (existing) throw new ValidationError(__('İş "{name}" zaten "{owner}" tarafından kayıtlı.', { name, owner: existing.owner }))
    if (registration.maxAttempts !== undefined && (registration.maxAttempts < 1 || registration.maxAttempts > 100)) {
      throw new ValidationError(__('İş "{name}" için maxAttempts 1-100 olmalı.', { name }))
    }
    this.#jobs.set(name, { owner, registration })
  }

  schedule(owner: string, registration: ScheduleRegistration, current?: ScheduleEntry['current']): void {
    if (!registration.name?.startsWith(`${owner}.`)) {
      throw new ValidationError(__('Zamanlama adı modül önekiyle başlamalı: "{name}" ({owner})', { name: registration.name, owner }))
    }
    if (!registration.job.name.startsWith(`${owner}.`)) throw new ValidationError(__('Zamanlama yalnızca modülün kendi işini çalıştırabilir.'))
    if (this.#schedules.has(registration.name)) throw new ValidationError(__('Zamanlama "{name}" zaten kayıtlı.', { name: registration.name }))
    this.#schedules.set(registration.name, {
      owner,
      name: registration.name,
      job: registration.job,
      cron: registration.cron,
      perCompany: registration.perCompany ?? true,
      expr: parseCron(registration.cron),
      ...(current ? { current } : {}),
    })
  }

  removeOwner(owner: string): void {
    for (const [name, e] of this.#jobs) if (e.owner === owner) this.#jobs.delete(name)
    for (const [name, e] of this.#schedules) if (e.owner === owner) this.#schedules.delete(name)
  }

  entry(name: string): JobEntry | undefined {
    return this.#jobs.get(name)
  }

  schedules(): ScheduleEntry[] {
    return [...this.#schedules.values()]
  }

  /** Commit sonrası işçiyi uyandırmak için. */
  onEnqueued(listener: () => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /** Modül adına kuyruğa alma yüzeyi (yalnızca kendi işleri). */
  accessFor(owner: string): JobQueueAccess {
    return {
      enqueue: async (job, payload, options) => {
        if (!job.name.startsWith(`${owner}.`)) {
          throw new ValidationError(__('"{owner}" yalnızca kendi işlerini kuyruğa alabilir: {name}', { owner, name: job.name }))
        }
        await this.enqueue(job, payload, options)
      },
    }
  }

  /** İşi kuyruğa alır; uniqueKey ile bekleyen aynı iş varsa false döner. */
  async enqueue<P>(job: JobDefinition<P>, payload: P, options: EnqueueOptions & { companyId?: string | null } = {}): Promise<boolean> {
    const entry = this.#jobs.get(job.name)
    if (!entry) throw new NotFoundError(__('İş "{name}" kayıtlı değil.', { name: job.name }))
    if (options.delayMs !== undefined && options.runAt !== undefined) throw new ValidationError(__('delayMs ve runAt birlikte verilemez.'))
    const state = this.#o.context.current()
    const now = this.#o.context.now()
    const availableAt = options.runAt ?? new Date(now.getTime() + Math.max(0, options.delayMs ?? 0))
    const json = JSON.stringify(payload ?? null)
    if (json.length > 64_000) throw new ValidationError(__('İş yükü çok büyük (en fazla 64 KB).'))
    const companyId = options.companyId !== undefined ? options.companyId : (state?.companyId ?? null)
    const actor = state?.principal
    const write = async () => {
      const uow = this.#o.tx.requireWritable()
      const result = await uow.connection.run(
        `INSERT OR IGNORE INTO core_jobs
           (id, name, company_id, actor_id, correlation_id, payload, status, attempts, max_attempts, unique_key, available_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?)`,
        [
          this.#o.ids.next(),
          job.name,
          companyId,
          actor ? (actor.onBehalfOf ?? actor.id) : null,
          state?.correlationId ?? this.#o.ids.next(),
          json,
          entry.registration.maxAttempts ?? this.#o.defaultMaxAttempts ?? 5,
          options.uniqueKey ?? null,
          availableAt.toISOString(),
          now.toISOString(),
        ]
      )
      if (result.changes > 0) uow.afterCommit(() => this.#listeners.forEach((l) => l()))
      return result.changes > 0
    }
    const active = this.#o.tx.current()
    return active && !active.readOnly ? write() : this.#o.tx.transaction(write)
  }

  /** Kirası dolan işleri yeniden bekletir, ardından bir parti talep eder. */
  async claim(now: Date, leaseMs: number, batch: number): Promise<JobRecord[]> {
    return this.#o.tx.transaction(async (uow) => {
      const iso = now.toISOString()
      await uow.connection.run(
        "UPDATE core_jobs SET status = 'pending', locked_until = NULL WHERE status = 'processing' AND locked_until < ?",
        [iso]
      )
      const rows = await uow.connection.all<Row>(
        `UPDATE core_jobs SET status = 'processing', attempts = attempts + 1, locked_until = ?
          WHERE id IN (SELECT id FROM core_jobs WHERE status = 'pending' AND available_at <= ? ORDER BY available_at, id LIMIT ?)
          RETURNING *`,
        [new Date(now.getTime() + leaseMs).toISOString(), iso, batch]
      )
      return rows.sort((a, b) => (a.available_at < b.available_at ? -1 : a.available_at > b.available_at ? 1 : a.id < b.id ? -1 : 1)).map(toRecord)
    })
  }

  async markDone(id: string, now: Date): Promise<void> {
    await this.#update("status = 'done', locked_until = NULL, last_error = NULL, finished_at = ?", [now.toISOString(), id])
  }

  async markRetry(id: string, availableAt: Date, error: string): Promise<void> {
    await this.#update("status = 'pending', locked_until = NULL, available_at = ?, last_error = ?", [availableAt.toISOString(), error.slice(0, 2000), id])
  }

  async markDead(id: string, now: Date, error: string): Promise<void> {
    await this.#update("status = 'dead', locked_until = NULL, last_error = ?, finished_at = ?", [error.slice(0, 2000), now.toISOString(), id])
  }

  /** Operatör: dead işi yeniden kuyruğa alır (atlas queue:retry). */
  async retry(id: string, now: Date): Promise<boolean> {
    const r = await this.#o.tx.transaction((uow) =>
      uow.connection.run(
        "UPDATE core_jobs SET status = 'pending', attempts = 0, available_at = ?, finished_at = NULL WHERE id = ? AND status = 'dead'",
        [now.toISOString(), id]
      )
    )
    return r.changes > 0
  }

  async status(): Promise<Record<JobStatus, number>> {
    const rows = await this.#o.tx
      .connectionForRead()
      .all<{ status: JobStatus; n: number }>('SELECT status, COUNT(*) AS n FROM core_jobs GROUP BY status')
    const out: Record<JobStatus, number> = { pending: 0, processing: 0, done: 0, dead: 0 }
    for (const r of rows) out[r.status] = Number(r.n)
    return out
  }

  async list(status: JobStatus, limit = 50): Promise<JobRecord[]> {
    const rows = await this.#o.tx
      .connectionForRead()
      .all<Row>('SELECT * FROM core_jobs WHERE status = ? ORDER BY available_at, id LIMIT ?', [status, Math.min(500, Math.max(1, limit))])
    return rows.map(toRecord)
  }

  /** Saklama süresi dolan tamamlanmış işleri siler; dead işler korunur. */
  async purge(doneBefore: Date, batch = 1000): Promise<number> {
    let total = 0
    for (;;) {
      const r = await this.#o.tx.transaction((uow) =>
        uow.connection.run(
          "DELETE FROM core_jobs WHERE id IN (SELECT id FROM core_jobs WHERE status = 'done' AND finished_at < ? LIMIT ?)",
          [doneBefore.toISOString(), batch]
        )
      )
      total += r.changes
      if (r.changes < batch) return total
    }
  }

  async #update(set: string, params: Array<string | null>): Promise<void> {
    await this.#o.tx.transaction((uow) => uow.connection.run(`UPDATE core_jobs SET ${set} WHERE id = ?`, params))
  }
}

export interface JobWorkerOptions {
  queue: JobQueue
  context: ExecutionContext
  ids: IdGenerator
  commands: CommandBus
  queries: QueryBus
  logger: Logger
  pollIntervalMs?: number
  batchSize?: number
  leaseMs?: number
  backoffBaseMs?: number
  backoffMaxMs?: number
  defaultTimeoutMs?: number
  /** Sır ve alan şifreleme (core-security ProtectionProvider). */
  protection?: { for(owner: string): { secrets: SecretAccess; crypto: FieldCrypto } }
  /** Tarihli parametreler. */
  parameters?: { access(): ParameterAccess }
  notifications?: { accessFor(owner: string): NotificationAccess }
  cache?: { accessFor(owner: string): CacheAccess }
  mail?: { accessFor(owner: string): MailAccess }
  /** Tamamlanmış işlerin saklama temizliği (en çok intervalMs'de bir). */
  retention?: { doneMs: number; intervalMs: number }
}

export interface JobRunResult {
  readonly claimed: number
  readonly done: number
  readonly retried: number
  readonly dead: number
}

/**
 * Kuyruk işçisi (PDF 3.8 worker): işi kuyruğa alındığı şirket bağlamında, sistem adına ve
 * başlatan kullanıcı namına çalıştırır. Başarısız iş üstel geri çekilmeyle yeniden denenir,
 * azami denemeden sonra dead olur.
 */
export class JobWorker {
  readonly #o: Required<Omit<JobWorkerOptions, 'retention' | 'protection' | 'parameters' | 'notifications' | 'cache' | 'mail'>> & Pick<JobWorkerOptions, 'retention' | 'protection' | 'parameters' | 'notifications' | 'cache' | 'mail'>
  #lastPurgeAt: number | undefined
  readonly #logger: Logger
  #timer: ReturnType<typeof setTimeout> | undefined
  #running: Promise<void> | undefined
  #again = false
  #started = false
  #unsubscribe: (() => void) | undefined
  #tick: () => void = () => {}

  constructor(options: JobWorkerOptions) {
    this.#o = {
      pollIntervalMs: 1000,
      batchSize: 10,
      leaseMs: 10 * 60_000,
      backoffBaseMs: 5_000,
      backoffMaxMs: 60 * 60_000,
      defaultTimeoutMs: 5 * 60_000,
      ...options,
    }
    this.#logger = options.logger.child({ component: 'jobs' })
  }

  start(): void {
    if (this.#started) return
    this.#started = true
    this.#tick = AsyncResource.bind(() => this.#trigger())
    this.#unsubscribe = this.#o.queue.onEnqueued(() => this.#schedule(0))
    this.#schedule(0)
    this.#logger.info('iş kuyruğu işçisi başladı', { pollIntervalMs: this.#o.pollIntervalMs })
  }

  async stop(): Promise<void> {
    if (!this.#started) return
    this.#started = false
    this.#unsubscribe?.()
    if (this.#timer) clearTimeout(this.#timer)
    await this.#running
    this.#logger.info('iş kuyruğu işçisi durdu')
  }

  backoffMs(attempt: number): number {
    return Math.min(this.#o.backoffMaxMs, this.#o.backoffBaseMs * 2 ** Math.max(0, attempt - 1))
  }

  async runOnce(): Promise<JobRunResult> {
    const jobs = await this.#o.queue.claim(this.#o.context.now(), this.#o.leaseMs, this.#o.batchSize)
    const result = { claimed: jobs.length, done: 0, retried: 0, dead: 0 }
    for (const job of jobs) result[await this.#process(job)]++
    return result
  }

  /** Çalıştırılabilir iş kalmayana kadar tur atar (test ve console için). */
  async drain(maxRounds = 100): Promise<JobRunResult> {
    const total = { claimed: 0, done: 0, retried: 0, dead: 0 }
    for (let i = 0; i < maxRounds; i++) {
      const r = await this.runOnce()
      total.claimed += r.claimed
      total.done += r.done
      total.retried += r.retried
      total.dead += r.dead
      if (r.claimed > 0) continue
      // Arka plan turu bir kayıt almış olabilir: o da bitmeden kuyruk boş sayılmaz
      if (!this.#running) break
      await this.#running
    }
    return total
  }

  async #purgeIfDue(): Promise<void> {
    const retention = this.#o.retention
    if (!retention) return
    const now = this.#o.context.now().getTime()
    if (this.#lastPurgeAt !== undefined && now - this.#lastPurgeAt < retention.intervalMs) return
    this.#lastPurgeAt = now
    try {
      const n = await this.#o.queue.purge(new Date(now - retention.doneMs))
      if (n > 0) this.#logger.info('tamamlanmış işler temizlendi', { count: n })
    } catch (error) {
      this.#logger.error('iş saklama temizliği başarısız', { error })
    }
  }

  async #process(job: JobRecord): Promise<'done' | 'retried' | 'dead'> {
    const { queue, context } = this.#o
    const entry = queue.entry(job.name)
    let error: unknown
    if (!entry) error = new InfrastructureError(`İş "${job.name}" için kayıtlı işleyici yok.`)
    else {
      try {
        const reg = entry.registration
        const payload = reg.validate ? reg.validate(job.payload) : job.payload
        const timeoutMs = reg.timeoutMs ?? this.#o.defaultTimeoutMs
        await context.run(
          { correlationId: job.correlationId, companyId: job.companyId ?? undefined, principal: workerPrincipal(job.actorId) },
          () => withTimeout(Promise.resolve(reg.handle(payload, this.#jobContext(job, entry.owner))), timeoutMs, job.name)
        )
      } catch (e) {
        error = e
      }
    }
    const now = context.now()
    if (error === undefined) {
      await queue.markDone(job.id, now)
      return 'done'
    }
    const message = isAtlasError(error) ? `${error.code}: ${error.message}` : error instanceof Error ? error.message : String(error)
    if (job.attempts >= job.maxAttempts || !entry) {
      await queue.markDead(job.id, now, message)
      this.#logger.error('iş dead durumuna geçti; operatör müdahalesi gerekli', {
        alert: 'jobs.dead',
        jobId: job.id,
        job: job.name,
        attempts: job.attempts,
        error: message,
      })
      return 'dead'
    }
    await queue.markRetry(job.id, new Date(now.getTime() + this.backoffMs(job.attempts)), message)
    this.#logger.warn('iş başarısız, yeniden denenecek', { jobId: job.id, job: job.name, attempt: job.attempts, error: message })
    return 'retried'
  }

  #jobContext(job: JobRecord, owner: string): JobContext {
    return {
      jobId: job.id,
      correlationId: job.correlationId,
      companyId: job.companyId ?? undefined,
      attempt: job.attempts,
      now: () => this.#o.context.now(),
      newId: () => this.#o.ids.next(),
      commands: this.#o.commands,
      queries: this.#o.queries,
      jobs: this.#o.queue.accessFor(owner),
      ...(this.#o.protection?.for(owner) ?? unprotected),
      parameters: this.#o.parameters?.access() ?? { get: notConfigured, require: notConfigured },
      notifications: this.#o.notifications?.accessFor(owner) ?? { notify: notConfigured },
      cache: this.#o.cache?.accessFor(owner) ?? { get: () => undefined, set: () => {}, delete: () => {}, getOrSet: (_k, _t, load) => load() },
      mail: this.#o.mail?.accessFor(owner) ?? noMail,
    }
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
        let r: JobRunResult
        do {
          this.#again = false
          r = await this.runOnce()
        } while (this.#started && (this.#again || r.claimed >= this.#o.batchSize))
        if (this.#started) await this.#purgeIfDue()
      } catch (error) {
        this.#logger.error('iş kuyruğu turu başarısız', { error })
      } finally {
        this.#running = undefined
        this.#schedule(this.#again ? 0 : this.#o.pollIntervalMs)
      }
    })()
  }
}

const notConfigured = (): never => {
  throw new InfrastructureError('Sır ve alan şifreleme yapılandırılmamış.')
}
const mailMissing = () => Promise.reject(new InfrastructureError('E-posta erişimi yapılandırılmamış.'))
const noMail: MailAccess = { canSend: false, send: mailMissing, receive: mailMissing }
const unprotected = {
  secrets: { get: notConfigured, set: notConfigured },
  crypto: { encrypt: notConfigured, decrypt: notConfigured, blindIndex: notConfigured },
}

function workerPrincipal(actorId: string | null): Principal {
  return actorId ? Object.freeze({ ...SYSTEM_PRINCIPAL, onBehalfOf: actorId }) : SYSTEM_PRINCIPAL
}

function withTimeout<T>(promise: Promise<T>, ms: number, name: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new InfrastructureError(`İş "${name}" ${ms} ms içinde bitmedi.`)), ms)
    timer.unref?.()
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

export interface SchedulerOptions {
  queue: JobQueue
  tx: TransactionManager
  context: ExecutionContext
  ids: IdGenerator
  logger: Logger
  /** perCompany zamanlamalar için etkin şirketler (base gelene kadar boş olabilir). */
  companies?: () => Promise<readonly string[]>
  timeZone?: string
  /** Kontrol aralığı. Varsayılan 30 sn. */
  intervalMs?: number
}

export interface ScheduleStatus {
  readonly name: string
  readonly owner: string
  readonly cron: string
  readonly perCompany: boolean
  readonly lastRunAt: string | null
  readonly nextRunAt: string | null
}

/**
 * Süreç içi zamanlayıcı (PDF: Scheduler; core_schedule_locks). Vakti gelen zamanlama için işi
 * kuyruğa alır; kilit tablosu tek instance'ta çalışmayı ve kaçırılan çalışmanın (sunucu
 * kapalıyken) bir kez telafi edilmesini sağlar. Asıl iş kuyruk işçisinde çalışır.
 */
export class Scheduler {
  readonly #o: SchedulerOptions
  readonly #logger: Logger
  readonly #instance: string
  #timer: ReturnType<typeof setInterval> | undefined
  #running: Promise<unknown> | undefined

  constructor(options: SchedulerOptions) {
    this.#o = options
    this.#logger = options.logger.child({ component: 'scheduler' })
    this.#instance = options.ids.next()
  }

  start(): void {
    if (this.#timer) return
    const tick = AsyncResource.bind(() => {
      if (this.#running) return
      this.#running = this.runDue()
        .catch((error: unknown) => this.#logger.error('zamanlayıcı turu başarısız', { error }))
        .finally(() => (this.#running = undefined))
    })
    this.#timer = setInterval(tick, this.#o.intervalMs ?? 30_000)
    this.#timer.unref?.()
    tick()
    this.#logger.info('zamanlayıcı başladı', { schedules: this.#o.queue.schedules().length })
  }

  async stop(): Promise<void> {
    if (this.#timer) clearInterval(this.#timer)
    this.#timer = undefined
    await this.#running
  }

  /** Vakti gelen zamanlamaları kuyruğa alır; kuyruğa alınan iş sayısını döner (atlas schedule:run). */
  async runDue(options: { force?: string } = {}): Promise<number> {
    const now = this.#o.context.now()
    let enqueued = 0
    for (const s of this.#o.queue.schedules()) {
      if (options.force && options.force !== s.name) continue
      const claimed = await this.#claim(s, now, options.force === s.name)
      if (!claimed) continue
      const companies: ReadonlyArray<string | null> = s.perCompany ? ((await this.#o.companies?.()) ?? []) : [null]
      const slot = now.toISOString().slice(0, 16)
      for (const companyId of companies) {
        const added = await this.#o.context.run({ correlationId: this.#o.ids.next(), principal: SYSTEM_PRINCIPAL }, () =>
          this.#o.queue.enqueue(s.job, undefined, { companyId, uniqueKey: `schedule:${s.name}:${slot}` })
        )
        if (added) enqueued++
      }
      this.#logger.info('zamanlanmış iş kuyruğa alındı', { schedule: s.name, companies: companies.length })
    }
    return enqueued
  }

  async list(): Promise<ScheduleStatus[]> {
    const rows = await this.#o.tx
      .connectionForRead()
      .all<{ name: string; last_run_at: string | null }>('SELECT name, last_run_at FROM core_schedule_locks')
    const last = new Map(rows.map((r) => [r.name, r.last_run_at]))
    const now = this.#o.context.now()
    return Promise.all(
      this.#o.queue.schedules().map(async (s) => {
        const live = s.current ? await s.current() : s
        return {
          name: s.name,
          owner: s.owner,
          cron: live?.expr.source ?? __('kapalı'),
          perCompany: s.perCompany,
          lastRunAt: last.get(s.name) ?? null,
          nextRunAt: live ? (nextCronRun(live.expr, now, this.#o.timeZone)?.toISOString() ?? null) : null,
        }
      })
    )
  }

  /**
   * Zamanlamanın vakti geldiyse kilidi alır ve last_run_at'i ilerletir. İlk görüşte çalıştırmaz,
   * yalnızca referans zamanı kaydeder (kurulumda geçmiş için toplu çalışma olmaz).
   */
  async #claim(s: ScheduleEntry, now: Date, force: boolean): Promise<boolean> {
    return this.#o.tx.transaction(async (uow) => {
      const row = await uow.connection.get<{ last_run_at: string | null }>(
        'SELECT last_run_at FROM core_schedule_locks WHERE name = ?',
        [s.name]
      )
      const iso = now.toISOString()
      if (!row && !force) {
        await uow.connection.run('INSERT INTO core_schedule_locks (name, last_run_at, owner) VALUES (?, ?, ?)', [s.name, iso, this.#instance])
        return false
      }
      if (!force) {
        const live: LiveSchedule | undefined = s.current ? await s.current() : s
        if (!live) return false
        const last = new Date(row!.last_run_at ?? iso)
        const next = nextCronRun(live.expr, live.since && live.since > last ? live.since : last, this.#o.timeZone)
        if (!next || next > now) return false
      }
      await uow.connection.run(
        `INSERT INTO core_schedule_locks (name, last_run_at, owner) VALUES (?, ?, ?)
         ON CONFLICT (name) DO UPDATE SET last_run_at = excluded.last_run_at, owner = excluded.owner`,
        [s.name, iso, this.#instance]
      )
      return true
    })
  }
}
