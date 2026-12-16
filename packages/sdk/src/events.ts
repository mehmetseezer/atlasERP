/**
 * Integration event sözleşmesi (PDF 6.1, 6.3). Ad `<modül>.<olay>.v<n>`
 * biçimindedir; `type` sürümsüz ad, `version` şema sürümüdür. Uyumsuz
 * değişiklik yeni sürüm (v2) ve geçiş süresince çift yayım gerektirir (PDF 6.4).
 */
export interface EventDefinition<P> {
  readonly kind: 'event'
  /** Tam ad, örn. sales.order-confirmed.v1 */
  readonly name: string
  /** Sürümsüz ad, örn. sales.order-confirmed */
  readonly type: string
  readonly version: number
  /** @internal yalnızca tip taşıyıcı */
  readonly __types?: { payload: P }
}

export const EVENT_NAME_PATTERN = /^([a-z][a-z0-9_]*\.[a-z][a-z0-9-]*)\.v([1-9][0-9]*)$/

export function parseEventName(name: string): { type: string; version: number } | undefined {
  const match = EVENT_NAME_PATTERN.exec(name)
  return match ? { type: match[1]!, version: Number(match[2]) } : undefined
}

export function defineEvent<P>(name: string): EventDefinition<P> {
  const parsed = parseEventName(name)
  if (!parsed) throw new Error(`Geçersiz olay adı "${name}" (<modül>.<olay>.v<n> bekleniyor).`)
  return Object.freeze({ kind: 'event', name, type: parsed.type, version: parsed.version })
}

/** Olay zarfı (PDF 6.3). Tüketiciye bu biçimde teslim edilir. */
export interface EventEnvelope<P = unknown> {
  readonly eventId: string
  /** Tam ad (type + sürüm), örn. sales.order-confirmed.v1 */
  readonly name: string
  readonly type: string
  readonly version: number
  /** UTC, ISO-8601 */
  readonly occurredAt: string
  readonly companyId: string | null
  readonly actorId: string | null
  /** Aggregate bazında sıralama: aynı aggregate'in olayları seq sırasıyla işlenir. */
  readonly aggregateId: string
  readonly seq: number
  readonly correlationId: string
  /** Bu olayı tetikleyen olay (tüketici içinde yayımlandıysa). */
  readonly causationId: string | null
  readonly payload: P
  /** Kaçıncı teslim denemesi (1'den başlar). */
  readonly attempt: number
}

export interface PublishOptions {
  /**
   * Sıralama anahtarı. Aynı aggregate'in olayları yayım sırasıyla teslim
   * edilir; verilmezse olay kendi başına bir sıra oluşturur.
   */
  readonly aggregateId?: string
}

/** Olay yayımlama: aynı transaction'da outbox'a yazar (PDF 6.2). */
export type PublishFn = <P>(event: EventDefinition<P>, payload: P, options?: PublishOptions) => void

export interface PublisherRegistration<P> {
  readonly event: EventDefinition<P>
  /**
   * Yayımlayanın şeması: yayım anında payload'ı doğrular ve tüketici sözleşme
   * testlerinde (PDF 6.4) kaynak olarak kullanılır. Hata fırlatırsa yayım ve
   * transaction geri alınır.
   */
  validate?(payload: unknown): P
}

export interface PublisherRegistry {
  /** Manifest events.publishes içinde bildirilmiş bir olayı yayımcı olarak kaydeder. */
  register<P>(registration: PublisherRegistration<P>): void
}
