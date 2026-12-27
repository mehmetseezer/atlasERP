import { ValidationError, type IdGenerator, __, translateStored } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'
import type { NotificationAccess, NotificationInput } from '@atlas/sdk'

export interface NotificationRecord {
  readonly id: string
  readonly kind: string
  readonly title: string
  readonly body: string | null
  readonly link: string | null
  readonly resourceType: string | null
  readonly resourceId: string | null
  readonly actorId: string | null
  readonly createdAt: string
  readonly readAt: string | null
}

export interface DeliveredNotification extends NotificationRecord {
  readonly userId: string
  readonly companyId: string
}

const KIND = /^[a-z][a-z0-9_-]*\.[a-z0-9][a-z0-9_.-]*$/

interface Row {
  id: string
  kind: string
  title: string
  body: string | null
  link: string | null
  resource_type: string | null
  resource_id: string | null
  actor_id: string | null
  created_at: string
  read_at: string | null
}

const toRecord = (r: Row): NotificationRecord => ({
  id: r.id,
  kind: r.kind,
  // Bildirim kaynak dilde saklanır, okuyanın dilinde gösterilir (ADR-0064).
  title: translateStored(r.title),
  body: r.body && translateStored(r.body),
  link: r.link,
  resourceType: r.resource_type,
  resourceId: r.resource_id,
  actorId: r.actor_id,
  createdAt: r.created_at,
  readAt: r.read_at,
})

/**
 * E-posta kanalı kancası: bildirim yazıldığı transaction içinde, e-postayı kapatmamış alıcıların
 * bildirim kimlikleriyle çağrılır (gönderim kuyruktan, commit sonrası yapılır).
 */
export interface NotificationEmailChannel {
  enqueue(notificationIds: readonly string[]): Promise<void>
}

export interface NotificationServiceOptions {
  readonly tx: TransactionManager
  readonly context: ExecutionContext
  readonly ids: IdGenerator
  readonly email?: NotificationEmailChannel
}

/**
 * Bildirim servisi (Modül Kitapçığı 02 · Bildirimler): uygulama içi kutuya yazar (aktif
 * transaction'a katılır), e-posta kanalını kuyruğa alır ve commit sonrası dinleyicilere iletir.
 * Canlı iletim RealtimeRelay ile core_notifications tablosundan yapılır (PDF 14.5); böylece ayrı
 * worker sürecinde oluşan bildirim de tarayıcıya ulaşır.
 */
export class NotificationService {
  readonly #o: NotificationServiceOptions
  readonly #listeners = new Set<(n: DeliveredNotification) => void>()
  #email: NotificationEmailChannel | undefined

  constructor(options: NotificationServiceOptions) {
    this.#o = options
    this.#email = options.email
  }

  /** E-posta kanalını sonradan bağlar (kuyruk ve kimlik kaynağı hazır olduğunda). */
  attachEmail(channel: NotificationEmailChannel | undefined): void {
    this.#email = channel
  }

  /** Commit sonrası her bildirim için çağrılır (canlı iletim). */
  onDelivered(listener: (n: DeliveredNotification) => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  async notify(userIds: readonly string[], input: NotificationInput): Promise<number> {
    if (!KIND.test(input.kind)) throw new ValidationError(__('Bildirim türü "<modül>.<olay>" biçiminde olmalı: "{kind}"', { kind: input.kind }))
    if (!input.title || input.title.length > 200) throw new ValidationError(__('Bildirim başlığı 1-200 karakter olmalı.'))
    if (input.body && input.body.length > 2000) throw new ValidationError(__('Bildirim metni en fazla 2000 karakter olabilir.'))
    if (input.link && (!input.link.startsWith('/') || input.link.startsWith('//'))) throw new ValidationError(__('Bildirim bağlantısı uygulama içi yol olmalı.'))
    const companyId = this.#o.context.requireCompanyId()
    const actor = this.#o.context.current()?.principal
    const actorId = actor ? (actor.onBehalfOf ?? actor.userId ?? actor.id) : null
    const targets = [...new Set(userIds)].filter((u) => u && (input.includeActor || u !== actorId))
    if (targets.length === 0) return 0
    const write = async () => {
      const uow = this.#o.tx.requireWritable()
      let recipients = targets
      let emailMuted = new Set<string>()
      if (!input.mandatory) {
        const placeholders = targets.map(() => '?').join(', ')
        const off = await uow.connection.all<{ user_id: string; channel: string }>(
          `SELECT user_id, channel FROM core_notification_prefs WHERE kind = ? AND enabled = 0 AND user_id IN (${placeholders})`,
          [input.kind, ...targets]
        )
        const muted = new Set(off.filter((r) => r.channel === 'in_app').map((r) => r.user_id))
        emailMuted = new Set(off.filter((r) => r.channel === 'email').map((r) => r.user_id))
        recipients = targets.filter((u) => !muted.has(u))
      }
      const now = this.#o.context.now().toISOString()
      const delivered: DeliveredNotification[] = []
      for (const userId of recipients) {
        const id = this.#o.ids.next()
        await uow.connection.run(
          `INSERT INTO core_notifications (id, company_id, user_id, kind, title, body, link, resource_type, resource_id, actor_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, companyId, userId, input.kind, input.title, input.body ?? null, input.link ?? null, input.resource?.type ?? null, input.resource?.id ?? null, actorId, now]
        )
        delivered.push({
          id,
          userId,
          companyId,
          kind: input.kind,
          title: input.title,
          body: input.body ?? null,
          link: input.link ?? null,
          resourceType: input.resource?.type ?? null,
          resourceId: input.resource?.id ?? null,
          actorId,
          createdAt: now,
          readAt: null,
        })
      }
      const email = this.#email
      const mailIds = delivered.filter((n) => !emailMuted.has(n.userId)).map((n) => n.id)
      if (email && mailIds.length) await email.enqueue(mailIds)
      if (delivered.length) uow.afterCommit(() => delivered.forEach((n) => this.#listeners.forEach((l) => l(n))))
      return delivered.length
    }
    const active = this.#o.tx.current()
    return active && !active.readOnly ? write() : this.#o.tx.transaction(write)
  }

  async list(userId: string, options: { unreadOnly?: boolean; limit?: number } = {}): Promise<NotificationRecord[]> {
    const companyId = this.#o.context.requireCompanyId()
    const limit = Math.min(Math.max(1, Math.trunc(options.limit ?? 30)), 200)
    const rows = await this.#o.tx
      .connectionForRead()
      .all<Row>(
        `SELECT id, kind, title, body, link, resource_type, resource_id, actor_id, created_at, read_at FROM core_notifications
          WHERE user_id = ? AND company_id = ? ${options.unreadOnly ? 'AND read_at IS NULL' : ''} ORDER BY created_at DESC, id DESC LIMIT ?`,
        [userId, companyId, limit]
      )
    return rows.map(toRecord)
  }

  async unreadCount(userId: string): Promise<number> {
    const companyId = this.#o.context.requireCompanyId()
    const row = await this.#o.tx
      .connectionForRead()
      .get<{ n: number }>('SELECT COUNT(*) AS n FROM core_notifications WHERE user_id = ? AND company_id = ? AND read_at IS NULL', [userId, companyId])
    return Number(row?.n ?? 0)
  }

  /** ids verilmezse kullanıcının bu şirketteki bütün bildirimleri okundu olur. */
  async markRead(userId: string, ids?: readonly string[]): Promise<number> {
    const companyId = this.#o.context.requireCompanyId()
    const now = this.#o.context.now().toISOString()
    const r = await this.#o.tx.transaction((uow) =>
      ids && ids.length
        ? uow.connection.run(
            `UPDATE core_notifications SET read_at = ? WHERE user_id = ? AND company_id = ? AND read_at IS NULL AND id IN (${ids.map(() => '?').join(', ')})`,
            [now, userId, companyId, ...ids]
          )
        : uow.connection.run('UPDATE core_notifications SET read_at = ? WHERE user_id = ? AND company_id = ? AND read_at IS NULL', [now, userId, companyId])
    )
    return r.changes
  }

  /** Kullanıcının kapattığı tür/kanal çiftleri ve bugüne kadar aldığı bildirim türleri. */
  async preferences(
    userId: string
  ): Promise<{ kinds: string[]; disabled: Array<{ kind: string; channel: 'in_app' | 'email' }> }> {
    const read = this.#o.tx.connectionForRead()
    const kinds = await read.all<{ kind: string }>(
      'SELECT DISTINCT kind FROM core_notifications WHERE user_id = ? UNION SELECT DISTINCT kind FROM core_notification_prefs WHERE user_id = ? ORDER BY kind',
      [userId, userId]
    )
    const off = await read.all<{ kind: string; channel: 'in_app' | 'email' }>(
      'SELECT kind, channel FROM core_notification_prefs WHERE user_id = ? AND enabled = 0 ORDER BY kind, channel',
      [userId]
    )
    return { kinds: kinds.map((k) => k.kind), disabled: off }
  }

  /** Tek bildirimi okundu yapar ve bağlantısını döner (kullanıcının kendi bildirimi değilse undefined). */
  async open(userId: string, id: string): Promise<{ link: string | null } | undefined> {
    const companyId = this.#o.context.requireCompanyId()
    const row = await this.#o.tx
      .connectionForRead()
      .get<{ link: string | null }>(
        'SELECT link FROM core_notifications WHERE id = ? AND user_id = ? AND company_id = ?',
        [id, userId, companyId]
      )
    if (!row) return undefined
    await this.markRead(userId, [id])
    return { link: row.link }
  }

  async setPreference(userId: string, kind: string, channel: 'in_app' | 'email', enabled: boolean): Promise<void> {
    if (!KIND.test(kind)) throw new ValidationError(__('Geçersiz bildirim türü: {kind}', { kind }))
    await this.#o.tx.transaction((uow) =>
      uow.connection.run(
        'INSERT INTO core_notification_prefs (user_id, kind, channel, enabled) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, kind, channel) DO UPDATE SET enabled = excluded.enabled',
        [userId, kind, channel, enabled ? 1 : 0]
      )
    )
  }

  /** Okunmuş ve saklama süresi dolmuş bildirimleri siler. */
  async purge(readBefore: Date): Promise<number> {
    const r = await this.#o.tx.transaction((uow) =>
      uow.connection.run('DELETE FROM core_notifications WHERE read_at IS NOT NULL AND read_at < ?', [readBefore.toISOString()])
    )
    return r.changes
  }

  /** Modül adına gönderim yüzeyi (tür modül önekli olmalı). */
  accessFor(owner: string): NotificationAccess {
    return {
      notify: async (userIds, input) => {
        if (!input.kind.startsWith(`${owner}.`)) throw new ValidationError(__('"{owner}" yalnızca kendi bildirim türlerini gönderebilir: {kind}', { owner, kind: input.kind }))
        return this.notify(userIds, input)
      },
    }
  }
}
