import { NotFoundError, ValidationError, type IdGenerator, __, sourceText, translateStored } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'
import type { AuditChanges, HistoryEntry } from '@atlas/sdk'
import type { AuditService } from '@atlas/core-security'
import type { FileService, StoredFile } from './storage.ts'
import type { NotificationService } from './notifications.ts'

export type ActivityKind = 'comment' | 'note' | 'attachment'

export interface ActivityEntry {
  readonly id: string
  readonly kind: ActivityKind
  readonly body: string | null
  readonly fileId: string | null
  readonly mentions: readonly string[]
  readonly actorId: string | null
  readonly createdAt: string
}

/** Denetim kaydındaki bir işlemin zamanı ve yapanı */
export interface ActivityStep {
  readonly at: string
  readonly by: string | null
}

/** Zaman çizelgesi öğesi: etkinlik kaydı veya audit'ten gelen değişiklik. */
export type TimelineItem =
  | ({ readonly source: 'activity' } & ActivityEntry)
  | {
      readonly source: 'audit'
      readonly id: string
      readonly action: string
      readonly changes: unknown
      readonly actorId: string | null
      readonly createdAt: string
    }

export interface ActivityServiceOptions {
  tx: TransactionManager
  context: ExecutionContext
  ids: IdGenerator
  files: FileService
  audit?: AuditService
  /** Yorumda takipçilere ve bahsedilenlere bildirim. */
  notifications?: NotificationService
  /** `@kullanıcı` adını kullanıcı kimliğine çevirir (kimlik yönetimi gelince bağlanır). */
  resolveMention?: (handle: string) => Promise<string | undefined>
  /** Kullanıcının görünen adı (kaydın geçmişinde). */
  resolveName?: (userId: string) => Promise<string | undefined>
}

interface Row {
  id: string
  kind: ActivityKind
  body: string | null
  file_id: string | null
  mentions: string | null
  actor_id: string | null
  created_at: string
}

const RESOURCE_TYPE = /^[a-z][a-z0-9_-]*(\.[a-z0-9_.-]+)?$/
const MENTION = /(?:^|[^\w@])@([A-Za-z0-9_.-]{2,64})/g
const MAX_BODY = 10_000

const toEntry = (r: Row): ActivityEntry => ({
  id: r.id,
  kind: r.kind,
  // Sistemin yazdığı not okuyanın dilinde gösterilir; kullanıcının yorumu olduğu gibi kalır (ADR-0064).
  body: r.body && r.kind === 'note' ? translateStored(r.body) : r.body,
  fileId: r.file_id,
  mentions: r.mentions ? (JSON.parse(r.mentions) as string[]) : [],
  actorId: r.actor_id,
  createdAt: r.created_at,
})

/** Yorumdaki `@kullanıcı` bahsetmeleri (tekrarsız). */
export function parseMentions(body: string): string[] {
  return [...new Set([...body.matchAll(MENTION)].map((m) => m[1]!.replace(/[.-]+$/, '')))]
}

/**
 * Etkinlik akışı (Modül Kitapçığı 2: yorum, sistem notu, ek, takipçi). Kayıtlar şirket
 * kapsamlıdır ve silinmez, gizlenir. Alan ve durum değişiklikleri audit'ten okunup
 * zaman çizelgesine katılır. Kaynağı okuma yetkisi çağıran katmanda denetlenir.
 */
export class ActivityService {
  readonly #o: ActivityServiceOptions

  constructor(options: ActivityServiceOptions) {
    this.#o = options
  }

  /** Kullanıcı yorumu; yazan kişi kaydı otomatik takip eder. */
  async comment(resourceType: string, resourceId: string, body: string, link?: string): Promise<ActivityEntry> {
    const text = this.#body(body)
    const actor = this.#o.context.current()?.principal?.id
    return this.#o.tx.transaction(async () => {
      const entry = await this.#insert('comment', resourceType, resourceId, { body: text, mentions: parseMentions(text) })
      if (actor) await this.follow(resourceType, resourceId, actor)
      if (this.#o.notifications) {
        const mentioned: string[] = []
        for (const handle of entry.mentions) {
          const id = await this.#o.resolveMention?.(handle)
          if (id) mentioned.push(id)
        }
        const resource = { type: resourceType, id: resourceId }
        const preview = text.length > 140 ? `${text.slice(0, 137)}…` : text
        if (mentioned.length) await this.#o.notifications.notify(mentioned, { kind: 'core.mention', title: sourceText('Bir yorumda sizden bahsedildi'), body: preview, resource, mandatory: false, ...(link ? { link } : {}) })
        const followers = (await this.followers(resourceType, resourceId)).filter((u) => !mentioned.includes(u))
        if (followers.length) await this.#o.notifications.notify(followers, { kind: 'core.comment', title: sourceText('Takip ettiğiniz kayda yorum yazıldı'), body: preview, resource, ...(link ? { link } : {}) })
      }
      return entry
    })
  }

  /** Sistem notu (ör. "e-Fatura GİB'e iletildi"). */
  note(resourceType: string, resourceId: string, body: string): Promise<ActivityEntry> {
    return this.#o.tx.transaction(() => this.#insert('note', resourceType, resourceId, { body: this.#body(body) }))
  }

  /** Daha önce yüklenmiş bir dosyayı kayda ek olarak bağlar. */
  async attach(resourceType: string, resourceId: string, fileId: string): Promise<ActivityEntry> {
    const file = await this.#o.files.get(fileId)
    return this.#o.tx.transaction(() => this.#insert('attachment', resourceType, resourceId, { body: file.name, fileId }))
  }

  /** Kullanıcının açtığı kayıtlar: denetim kaydındaki ilk başarılı işlemi onun olanlar. */
  async openedByMe(resourceType: string): Promise<string[]> {
    const companyId = this.#o.context.requireCompanyId()
    const me = this.#o.context.current()?.principal?.id
    if (!me) return []
    const rows = await this.#o.tx.connectionForRead().all<{ resource_id: string }>(
      `SELECT DISTINCT a.resource_id FROM core_audit_log a
        WHERE a.actor_id = ? AND a.resource_type = ? AND a.company_id = ? AND a.outcome = 'success'
          AND NOT EXISTS (SELECT 1 FROM core_audit_log b WHERE b.resource_type = a.resource_type
            AND b.resource_id = a.resource_id AND b.outcome = 'success' AND b.seq < a.seq)`,
      [me, resourceType, companyId]
    )
    return rows.map((r) => r.resource_id)
  }

  /** Dosyayı depoya yazar ve kayda ekler; ek kaydı yazılamazsa dosya da kaydedilmez. */
  async upload(resourceType: string, resourceId: string, input: { name: string; data: Uint8Array }): Promise<ActivityEntry> {
    this.#company(resourceType, resourceId)
    return this.#o.tx.transaction(async () => this.attach(resourceType, resourceId, (await this.#o.files.store(input)).id))
  }

  /** Kaydın denetim kaydındaki ilk ve son işlemi. */
  async span(resourceType: string, resourceId: string): Promise<{ first?: ActivityStep; last?: ActivityStep }> {
    const companyId = this.#company(resourceType, resourceId)
    const step = async (order: 'ASC' | 'DESC'): Promise<ActivityStep | undefined> => {
      const row = await this.#o.tx.connectionForRead().get<{ actor_id: string | null; occurred_at: string }>(
        `SELECT actor_id, occurred_at FROM core_audit_log
          WHERE resource_type = ? AND resource_id = ? AND company_id = ? AND outcome = 'success' ORDER BY seq ${order} LIMIT 1`,
        [resourceType, resourceId, companyId]
      )
      return row && { at: row.occurred_at, by: row.actor_id ? ((await this.#o.resolveName?.(row.actor_id)) ?? null) : null }
    }
    const [first, last] = [await step('ASC'), await step('DESC')]
    return first && last ? { first, last } : {}
  }

  /** Kaydın görünür ekleri, en yeni önce. */
  async attachments(resourceType: string, resourceId: string): Promise<Array<{ id: string; file: StoredFile; by: string | null; at: string }>> {
    const companyId = this.#company(resourceType, resourceId)
    const rows = await this.#o.tx
      .connectionForRead()
      .all<Row>(
        `SELECT id, kind, body, file_id, mentions, actor_id, created_at FROM core_activity
          WHERE company_id = ? AND resource_type = ? AND resource_id = ? AND kind = 'attachment' AND hidden_at IS NULL
          ORDER BY created_at DESC, id DESC`,
        [companyId, resourceType, resourceId]
      )
    return Promise.all(
      rows.map(async (r) => ({
        id: r.id,
        file: await this.#o.files.get(r.file_id!),
        by: r.actor_id ? ((await this.#o.resolveName?.(r.actor_id)) ?? null) : null,
        at: r.created_at,
      }))
    )
  }

  /** Yorumu veya eki gizler (silinmez). Ek gizlenirse dosyası da gizlenir. */
  async hide(activityId: string): Promise<void> {
    const companyId = this.#o.context.requireCompanyId()
    await this.#o.tx.transaction(async (uow) => {
      const row = await uow.connection.get<{ kind: ActivityKind; file_id: string | null }>(
        'SELECT kind, file_id FROM core_activity WHERE id = ? AND company_id = ? AND hidden_at IS NULL',
        [activityId, companyId]
      )
      if (!row) throw new NotFoundError(__('Etkinlik kaydı bulunamadı.'))
      if (row.kind === 'note') throw new ValidationError(__('Sistem notları gizlenemez.'))
      await uow.connection.run('UPDATE core_activity SET hidden_at = ?, hidden_by = ? WHERE id = ?', [
        this.#o.context.now().toISOString(),
        this.#o.context.current()?.principal?.id ?? null,
        activityId,
      ])
      if (row.file_id) await this.#o.files.hide(row.file_id)
    })
  }

  async follow(resourceType: string, resourceId: string, userId: string): Promise<void> {
    const companyId = this.#company(resourceType, resourceId)
    await this.#o.tx.transaction((uow) =>
      uow.connection.run(
        'INSERT INTO core_followers (company_id, resource_type, resource_id, user_id, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
        [companyId, resourceType, resourceId, userId, this.#o.context.now().toISOString()]
      )
    )
  }

  async unfollow(resourceType: string, resourceId: string, userId: string): Promise<void> {
    const companyId = this.#company(resourceType, resourceId)
    await this.#o.tx.transaction((uow) =>
      uow.connection.run('DELETE FROM core_followers WHERE company_id = ? AND resource_type = ? AND resource_id = ? AND user_id = ?', [
        companyId,
        resourceType,
        resourceId,
        userId,
      ])
    )
  }

  async followers(resourceType: string, resourceId: string): Promise<string[]> {
    const companyId = this.#company(resourceType, resourceId)
    const rows = await this.#o.tx
      .connectionForRead()
      .all<{ user_id: string }>(
        'SELECT user_id FROM core_followers WHERE company_id = ? AND resource_type = ? AND resource_id = ? ORDER BY created_at, user_id',
        [companyId, resourceType, resourceId]
      )
    return rows.map((r) => r.user_id)
  }

  /** Kaydın zaman çizelgesi (en yeni önce): görünür etkinlikler + başarılı audit kayıtları. */
  async timeline(resourceType: string, resourceId: string, limit = 50): Promise<TimelineItem[]> {
    const companyId = this.#company(resourceType, resourceId)
    const n = Math.min(Math.max(1, Math.trunc(limit)), 200)
    const rows = await this.#o.tx
      .connectionForRead()
      .all<Row>(
        `SELECT id, kind, body, file_id, mentions, actor_id, created_at FROM core_activity
          WHERE company_id = ? AND resource_type = ? AND resource_id = ? AND hidden_at IS NULL
          ORDER BY created_at DESC, id DESC LIMIT ?`,
        [companyId, resourceType, resourceId, n]
      )
    const items: TimelineItem[] = rows.map((r) => ({ source: 'activity' as const, ...toEntry(r) }))
    if (this.#o.audit) {
      const audits = await this.#o.audit.history({ resourceType, resourceId, companyId, limit: n })
      for (const a of audits) {
        if (a.outcome !== 'success') continue
        items.push({ source: 'audit', id: a.id, action: a.action, changes: a.changes, actorId: a.actorId, createdAt: a.occurredAt })
      }
    }
    return items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1)).slice(0, n)
  }

  /** Modüllerin okuduğu geçmiş: zaman çizelgesi, işlemi yapanların adıyla. */
  async history(resourceType: string, resourceId: string, limit?: number): Promise<HistoryEntry[]> {
    const items = await this.timeline(resourceType, resourceId, limit)
    const names = new Map<string, string | null>()
    for (const id of new Set(items.map((i) => i.actorId)))
      if (id) names.set(id, (await this.#o.resolveName?.(id)) ?? null)
    return items.map((i) => ({
      id: i.id,
      kind: i.source === 'audit' ? 'change' : i.kind,
      body: i.source === 'audit' ? null : i.body,
      action: i.source === 'audit' ? i.action : null,
      changes: i.source === 'audit' ? ((i.changes as AuditChanges | null) ?? null) : null,
      actorName: i.actorId ? (names.get(i.actorId) ?? null) : null,
      at: i.createdAt,
    }))
  }

  async #insert(
    kind: ActivityKind,
    resourceType: string,
    resourceId: string,
    data: { body?: string; fileId?: string; mentions?: string[] }
  ): Promise<ActivityEntry> {
    const companyId = this.#company(resourceType, resourceId)
    const row: Row = {
      id: this.#o.ids.next(),
      kind,
      body: data.body ?? null,
      file_id: data.fileId ?? null,
      mentions: data.mentions?.length ? JSON.stringify(data.mentions) : null,
      actor_id: this.#o.context.current()?.principal?.id ?? null,
      created_at: this.#o.context.now().toISOString(),
    }
    await this.#o.tx.requireWritable().connection.run(
      `INSERT INTO core_activity (id, company_id, resource_type, resource_id, kind, body, file_id, mentions, actor_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.id, companyId, resourceType, resourceId, kind, row.body, row.file_id, row.mentions, row.actor_id, row.created_at]
    )
    return toEntry(row)
  }

  #company(resourceType: string, resourceId: string): string {
    if (!RESOURCE_TYPE.test(resourceType)) throw new ValidationError(__('Geçersiz kaynak türü: {resourceType}', { resourceType }))
    if (!resourceId || resourceId.length > 64) throw new ValidationError(__('Geçersiz kaynak kimliği.'))
    return this.#o.context.requireCompanyId()
  }

  #body(body: string): string {
    const text = (body ?? '').trim()
    if (!text) throw new ValidationError(__('Metin boş olamaz.'))
    if (text.length > MAX_BODY) throw new ValidationError(__('Metin en fazla {MAX_BODY} karakter olabilir.', { MAX_BODY }))
    return text
  }
}
