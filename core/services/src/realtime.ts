import type { Logger } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'

/**
 * Gerçek zamanlı iletim (PDF 14.5: Outbox → Transmit → Turbo Stream).
 *
 * Kaynak her zaman veritabanıdır: commit edilmiş bildirimler (core_notifications) ve manifest'te
 * `realtime: true` işaretli olaylar (core_outbox). Relay HTTP sürecinde çalışır ve bu tabloları
 * kısa aralıklarla okur; commit sonrası kancalarla hemen uyandırılır. Böylece olay ayrı bir worker
 * sürecinde üretilse bile (ATLAS_EMBEDDED_WORKER=false) tarayıcıya ulaşır ve ayrı bir WebSocket
 * altyapısı kurulmaz.
 *
 * Kanallar şirket bağlamıyla hizalıdır; yetkilendirme sunum katmanında aynı kuralla yapılır:
 *   company/{companyId}/users/{userId}/notifications   yalnızca o kullanıcı
 *   company/{companyId}/{modül}                        şirketin üyeleri
 *
 * Olay kanalına veri gönderilmez, yalnızca olay adı ve aggregate kimliği gider; sayfa kendini
 * normal route üzerinden yeniler (Turbo refresh). Yani canlı güncelleme yetki ve şirket
 * kapsamını atlayan bir arka kapı değildir (PDF 14.4 kritik kural).
 */
export interface RealtimeBroadcaster {
  broadcast(channel: string, payload: RealtimePayload): void
}

export type RealtimePayload = Record<string, string | number | boolean | null>

export interface RealtimeNotification {
  readonly id: string
  readonly companyId: string
  readonly userId: string
  readonly kind: string
  readonly title: string
  readonly body: string | null
  readonly link: string | null
  readonly createdAt: string
}

export interface RealtimeRelayOptions {
  readonly tx: TransactionManager
  readonly broadcaster: RealtimeBroadcaster
  readonly logger: Logger
  readonly now: () => Date
  /** Manifest'te realtime: true işaretli olay adları (ör. sales.order-confirmed.v1). */
  readonly realtimeEvents: () => ReadonlySet<string>
  /** Bildirimi tarayıcı yüküne çevirir (ör. Edge ile render edilmiş <turbo-stream>). */
  readonly formatNotification?: (n: RealtimeNotification) => RealtimePayload | Promise<RealtimePayload>
  readonly pollIntervalMs?: number
  /**
   * Zaman damgası commit'ten önce alınır; daha erken damgalı bir satır daha geç görünür hale
   * gelebilir. Bu pencere kadar geriye bakılır, tekrarlar kimlikle elenir.
   */
  readonly overlapMs?: number
}

export const notificationChannel = (companyId: string, userId: string): string =>
  `company/${companyId}/users/${userId}/notifications`
export const moduleChannel = (companyId: string, module: string): string => `company/${companyId}/${module}`

const BATCH = 500

export class RealtimeRelay {
  readonly #o: RealtimeRelayOptions
  readonly #seen = new Map<string, number>()
  #notificationCursor = ''
  #eventCursor = ''
  #timer: ReturnType<typeof setTimeout> | undefined
  #running: Promise<void> | undefined
  #again = false
  #started = false

  constructor(options: RealtimeRelayOptions) {
    this.#o = options
  }

  get started(): boolean {
    return this.#started
  }

  /** Geçmiş yeniden yayımlanmaz: imleç başlangıç anına konur. */
  start(): void {
    if (this.#started) return
    const now = this.#o.now().toISOString()
    this.#notificationCursor ||= now
    this.#eventCursor ||= now
    this.#started = true
    this.#schedule(0)
  }

  async stop(): Promise<void> {
    this.#started = false
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = undefined
    await this.#running
  }

  /** Commit sonrası kancalardan çağrılır. */
  wake(): void {
    this.#schedule(0)
  }

  /** Bir tur: yeni bildirimleri ve realtime olayları yayımlar; yayımlanan sayıyı döner. */
  async runOnce(): Promise<number> {
    if (!this.#notificationCursor) this.#notificationCursor = this.#o.now().toISOString()
    if (!this.#eventCursor) this.#eventCursor = this.#o.now().toISOString()
    let sent = 0
    sent += await this.#notifications()
    sent += await this.#events()
    this.#forgetOld()
    return sent
  }

  async #notifications(): Promise<number> {
    const since = this.#back(this.#notificationCursor)
    const rows = await this.#o.tx.connectionForRead().all<{
      id: string
      company_id: string
      user_id: string
      kind: string
      title: string
      body: string | null
      link: string | null
      created_at: string
    }>(
      `SELECT id, company_id, user_id, kind, title, body, link, created_at FROM core_notifications
        WHERE created_at >= ? ORDER BY created_at, id LIMIT ${BATCH}`,
      [since]
    )
    let sent = 0
    for (const r of rows) {
      if (r.created_at > this.#notificationCursor) this.#notificationCursor = r.created_at
      if (!this.#first(`n:${r.id}`)) continue
      const n: RealtimeNotification = {
        id: r.id,
        companyId: r.company_id,
        userId: r.user_id,
        kind: r.kind,
        title: r.title,
        body: r.body,
        link: r.link,
        createdAt: r.created_at,
      }
      const payload = (await this.#o.formatNotification?.(n)) ?? {
        type: 'notification',
        id: n.id,
        kind: n.kind,
        title: n.title,
        body: n.body,
        link: n.link,
        createdAt: n.createdAt,
      }
      sent += this.#send(notificationChannel(n.companyId, n.userId), payload)
    }
    return sent
  }

  async #events(): Promise<number> {
    const names = [...this.#o.realtimeEvents()]
    if (names.length === 0) return 0
    const since = this.#back(this.#eventCursor)
    const rows = await this.#o.tx.connectionForRead().all<{
      id: string
      event_name: string
      company_id: string | null
      aggregate_id: string
      occurred_at: string
    }>(
      `SELECT id, event_name, company_id, aggregate_id, occurred_at FROM core_outbox
        WHERE occurred_at >= ? AND event_name IN (${names.map(() => '?').join(', ')})
        ORDER BY occurred_at, id LIMIT ${BATCH}`,
      [since, ...names]
    )
    let sent = 0
    for (const r of rows) {
      if (r.occurred_at > this.#eventCursor) this.#eventCursor = r.occurred_at
      if (!r.company_id || !this.#first(`e:${r.id}`)) continue
      const module = r.event_name.slice(0, r.event_name.indexOf('.'))
      if (!module) continue
      sent += this.#send(moduleChannel(r.company_id, module), {
        type: 'event',
        event: r.event_name,
        aggregateId: r.aggregate_id,
      })
    }
    return sent
  }

  #send(channel: string, payload: RealtimePayload): number {
    try {
      this.#o.broadcaster.broadcast(channel, payload)
      return 1
    } catch (error) {
      this.#o.logger.warn('canlı iletim başarısız', { channel, error })
      return 0
    }
  }

  #back(cursor: string): string {
    return new Date(new Date(cursor).getTime() - (this.#o.overlapMs ?? 5000)).toISOString()
  }

  #first(key: string): boolean {
    if (this.#seen.has(key)) return false
    this.#seen.set(key, Date.now())
    return true
  }

  #forgetOld(): void {
    const limit = Date.now() - Math.max(60_000, (this.#o.overlapMs ?? 5000) * 4)
    for (const [key, at] of this.#seen) {
      if (at >= limit) break
      this.#seen.delete(key)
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

  readonly #tick = (): void => {
    this.#timer = undefined
    this.#running = this.runOnce()
      .then(() => undefined)
      .catch((error: unknown) => this.#o.logger.error('canlı iletim turu başarısız', { error }))
      .finally(() => {
        this.#running = undefined
        const again = this.#again
        this.#again = false
        this.#schedule(again ? 0 : (this.#o.pollIntervalMs ?? 1000))
      })
  }
}
