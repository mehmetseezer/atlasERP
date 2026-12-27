import { ConflictError, ValidationError, isAtlasError, __ } from '@atlas/kernel'
import {
  parseEventName,
  type EventDefinition,
  type EventEnvelope,
  type ConsumerContext,
  type PublisherRegistration,
  type SubscriberRegistration,
} from '@atlas/sdk'

export interface PublisherEntry {
  readonly owner: string
  readonly event: EventDefinition<unknown>
  validate?(payload: unknown): unknown
}

export interface SubscriberEntry {
  readonly owner: string
  /** Tüketici adı (<modül>.<ad>): inbox anahtarı. */
  readonly name: string
  readonly eventName: string
  handle(envelope: EventEnvelope<unknown>, ctx: ConsumerContext): Promise<void> | void
}

export interface EventRegistryOptions {
  /** Modül bu olayı manifest events.publishes içinde bildirmiş mi? */
  canPublish: (owner: string, eventName: string) => boolean
  /** Modül bu olayı manifest events.subscribes içinde bildirmiş mi? */
  canSubscribe: (owner: string, eventName: string) => boolean
}

const CONSUMER_NAME = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9-]*$/

function assertEventDefinition(event: unknown, where: string): asserts event is EventDefinition<unknown> {
  const e = event as Partial<EventDefinition<unknown>> | undefined
  if (!e || e.kind !== 'event' || typeof e.name !== 'string' || !parseEventName(e.name)) {
    throw new ValidationError(__('{where}: defineEvent() ile tanımlanmış bir olay bekleniyor.', { where }))
  }
}

/**
 * Yayımcı ve tüketici kayıt defteri (PDF 3.10 events.publish/subscribe, 6.4).
 * Kayıtlar manifest ile tutarlı olmak zorundadır; modül sahipliğine göre
 * geri alınabilir.
 */
export class EventRegistry {
  readonly #publishers = new Map<string, PublisherEntry>()
  readonly #subscribers = new Map<string, SubscriberEntry>()
  readonly #options: EventRegistryOptions

  constructor(options: EventRegistryOptions) {
    this.#options = options
  }

  registerPublisher<P>(owner: string, registration: PublisherRegistration<P>): void {
    assertEventDefinition(registration.event, `${owner}: events.publish.register`)
    const name = registration.event.name
    if (!this.#options.canPublish(owner, name)) {
      throw new ValidationError(__('"{owner}" modülü "{name}" olayını manifest events.publishes içinde bildirmemiş.', { owner, name }))
    }
    const existing = this.#publishers.get(name)
    if (existing) throw new ConflictError(__('"{name}" yayımcısı zaten "{owner}" tarafından kayıtlı.', { name, owner: existing.owner }))
    this.#publishers.set(name, {
      owner,
      event: registration.event as EventDefinition<unknown>,
      ...(registration.validate ? { validate: registration.validate.bind(registration) } : {}),
    })
  }

  registerSubscriber<P>(owner: string, registration: SubscriberRegistration<P>): void {
    assertEventDefinition(registration.event, `${owner}: events.subscribe.register`)
    const eventName = registration.event.name
    const name = registration.name
    if (typeof name !== 'string' || !CONSUMER_NAME.test(name) || !name.startsWith(`${owner}.`)) {
      throw new ValidationError(__('Tüketici adı "{owner}.<ad>" biçiminde olmalı: "{name}"', { owner, name: String(name) }))
    }
    if (typeof registration.handle !== 'function') throw new ValidationError(__('Tüketici "{name}" handle() tanımlamalı.', { name }))
    if (!this.#options.canSubscribe(owner, eventName)) {
      throw new ValidationError(__('"{owner}" modülü "{eventName}" olayını manifest events.subscribes içinde bildirmemiş.', { owner, eventName }))
    }
    const existing = this.#subscribers.get(name)
    if (existing) throw new ConflictError(__('Tüketici "{name}" zaten "{owner}" tarafından kayıtlı.', { name, owner: existing.owner }))
    this.#subscribers.set(name, {
      owner,
      name,
      eventName,
      handle: registration.handle.bind(registration) as SubscriberEntry['handle'],
    })
  }

  /**
   * Yayım öncesi denetim: manifest bildirimi zorunlu; yayımcı şema
   * kaydettiyse payload doğrulanır (doğrulanmış/dönüştürülmüş değer döner).
   */
  preparePublish(owner: string, event: EventDefinition<unknown>, payload: unknown): unknown {
    assertEventDefinition(event, `${owner}: publish`)
    if (!this.#options.canPublish(owner, event.name)) {
      throw new ValidationError(__('"{owner}" modülü "{name}" olayını manifest’te bildirmemiş.', { owner, name: event.name }))
    }
    return this.validatePayload(event.name, payload)
  }

  /** Yayımcının şemasına karşı doğrulama (tüketici sözleşme testleri de bunu kullanır; PDF 6.4). */
  validatePayload(eventName: string, payload: unknown): unknown {
    const publisher = this.#publishers.get(eventName)
    if (!publisher?.validate) return payload
    try {
      return publisher.validate(payload)
    } catch (error) {
      throw isAtlasError(error)
        ? error
        : new ValidationError(__('"{eventName}" payload şemaya uymuyor: {message}', { eventName, message: (error as Error).message }), [], { cause: error })
    }
  }

  /** Bir olayın tüketicileri, kayıt sırasıyla. */
  subscribersFor(eventName: string): SubscriberEntry[] {
    return [...this.#subscribers.values()].filter((s) => s.eventName === eventName)
  }

  publishers(): PublisherEntry[] {
    return [...this.#publishers.values()]
  }

  subscribers(): SubscriberEntry[] {
    return [...this.#subscribers.values()]
  }

  removeOwner(owner: string): void {
    for (const [name, entry] of this.#publishers) if (entry.owner === owner) this.#publishers.delete(name)
    for (const [name, entry] of this.#subscribers) if (entry.owner === owner) this.#subscribers.delete(name)
  }
}
