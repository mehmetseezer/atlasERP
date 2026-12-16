import type { EventDefinition, EventEnvelope, PublishFn, PublisherRegistry } from './events.ts'
import type { CommandBus, QueryBus } from './messages.ts'

/**
 * Tüketiciye verilen bağlam. Teslimat, inbox kaydıyla birlikte tek bir Unit
 * of Work içinde çalışır: handler hata verirse inbox kaydı ve yan etkiler
 * birlikte geri alınır, olay yeniden denenir.
 */
export interface ConsumerContext {
  readonly correlationId: string
  readonly companyId: string | undefined
  now(): Date
  newId(): string
  /** Aynı transaction'da yeni olay yayımlar; causationId bu olayın kimliği olur. */
  readonly publish: PublishFn
  /** Senkron komutlar tüketicinin Unit of Work'üne katılır (PDF 6.1). */
  readonly commands: CommandBus
  readonly queries: QueryBus
}

export interface SubscriberRegistration<P> {
  /** Tüketici adı: `<modül>.<ad>`; inbox idempotency anahtarının parçasıdır, değiştirilmemelidir. */
  readonly name: string
  readonly event: EventDefinition<P>
  handle(envelope: EventEnvelope<P>, ctx: ConsumerContext): Promise<void> | void
}

export interface SubscriberRegistry {
  /** Manifest events.subscribes içinde bildirilmiş bir olaya tüketici kaydeder. */
  register<P>(registration: SubscriberRegistration<P>): void
}

export interface EventRegistries {
  readonly publish: PublisherRegistry
  readonly subscribe: SubscriberRegistry
}
