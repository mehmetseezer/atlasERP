import type { CommandBus, QueryBus } from './messages.ts'
import type { JobDefinition, JobQueueAccess } from './job-queue.ts'
import type { FieldCrypto, SecretAccess } from './protection.ts'
import type { ParameterAccess } from './parameters.ts'
import type { MailAccess } from './mail.ts'
import type { CacheAccess, NotificationAccess } from './notifications.ts'

export * from './job-queue.ts'

/**
 * Arka plan işleri ve zamanlanmış işler (PDF: Queue, Scheduler; core_jobs). İş, kuyruğa
 * alındığı command'ın transaction'ıyla birlikte yazılır; commit edilmezse çalışmaz. İş,
 * kuyruğa alındığı şirket bağlamında, sistem adına ve başlatan kullanıcı namına çalışır.
 */
export interface JobContext {
  readonly jobId: string
  readonly correlationId: string
  readonly companyId: string | undefined
  /** 1'den başlar. */
  readonly attempt: number
  now(): Date
  newId(): string
  /** İş kendi transaction'ını açmaz; değişiklikleri command'larla yapar. */
  readonly commands: CommandBus
  readonly queries: QueryBus
  readonly jobs: JobQueueAccess
  readonly secrets: SecretAccess
  readonly crypto: FieldCrypto
  readonly parameters: ParameterAccess
  readonly notifications: NotificationAccess
  readonly cache: CacheAccess
  /** Manifest'te "mail" kabiliyeti bildirilmemişse çağrılar hata verir. */
  readonly mail: MailAccess
}

export interface JobRegistration<P> {
  readonly job: JobDefinition<P>
  /** Yük doğrulaması (çalıştırmadan önce). */
  validate?(payload: unknown): P
  handle(payload: P, ctx: JobContext): Promise<void> | void
  /** Varsayılan: kuyruk ayarı (5). */
  readonly maxAttempts?: number
  /** Bu süreyi aşan deneme başarısız sayılır. Varsayılan: 5 dakika. */
  readonly timeoutMs?: number
}

export interface ScheduleRegistration {
  /** `<modül>.<ad>`; zamanlayıcı kilidinin anahtarıdır. */
  readonly name: string
  readonly job: JobDefinition<void>
  /** 5 alanlı cron: dakika saat gün ay haftanın-günü (Europe/Istanbul). Ör. `0 8 * * 1-5`. */
  readonly cron: string
  /** true ise her etkin şirket için ayrı iş kuyruğa alınır (varsayılan); false ise şirketsiz tek iş. */
  readonly perCompany?: boolean
}

export interface JobRegistry {
  register<P>(registration: JobRegistration<P>): void
  schedule(registration: ScheduleRegistration): void
}
