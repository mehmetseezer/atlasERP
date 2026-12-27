import { createHash, randomBytes } from 'node:crypto'
import { NotFoundError, ValidationError, type IdGenerator, __ } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'
import type { AuditService } from './audit.ts'
import type { PermissionRegistry } from './authorization.ts'

/**
 * API token (PDF 8.5): 256 bit rastgele değer; yalnızca SHA-256 özeti saklanır. Token bir
 * kullanıcıya ve tek şirkete bağlıdır; kapsam (ability) listesi izin adlarıdır ve etkin yetki
 * = kullanıcının o şirketteki rol izinleri ∩ token kapsamı (IdentityBridge.can). Son kullanma
 * zorunludur, iptal anında geçerlidir, son kullanım zamanı tutulur.
 */
export interface ApiTokenInfo {
  readonly id: string
  readonly userId: string
  readonly companyId: string
  readonly name: string
  /** Gösterim için ilk 12 karakter (atl_ + 8). */
  readonly prefix: string
  readonly abilities: readonly string[]
  readonly expiresAt: string
  readonly lastUsedAt: string | null
  readonly revokedAt: string | null
  readonly createdAt: string
  readonly createdBy: string | null
}

export interface IssueTokenInput {
  readonly userId: string
  readonly companyId: string
  readonly name: string
  readonly abilities: readonly string[]
  /** 1–730 gün; varsayılan 90. */
  readonly expiresInDays?: number
}

export interface VerifiedToken {
  readonly id: string
  readonly userId: string
  readonly companyId: string
  readonly abilities: readonly string[]
}

export const API_TOKEN_PREFIX = 'atl_'
const TOKEN = /^atl_[A-Za-z0-9_-]{43}$/
const DAY_MS = 86_400_000
const TOUCH_INTERVAL_MS = 60_000

interface Row {
  id: string
  user_id: string
  company_id: string
  name: string
  prefix: string
  abilities: string
  expires_at: string
  last_used_at: string | null
  revoked_at: string | null
  created_at: string
  created_by: string | null
}

const toInfo = (r: Row): ApiTokenInfo => ({
  id: r.id,
  userId: r.user_id,
  companyId: r.company_id,
  name: r.name,
  prefix: r.prefix,
  abilities: JSON.parse(r.abilities) as string[],
  expiresAt: r.expires_at,
  lastUsedAt: r.last_used_at,
  revokedAt: r.revoked_at,
  createdAt: r.created_at,
  createdBy: r.created_by,
})

export function hashApiToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export class ApiTokenStore {
  readonly #o: {
    tx: TransactionManager
    context: ExecutionContext
    ids: IdGenerator
    audit?: AuditService | undefined
    permissions?: PermissionRegistry | undefined
  }

  constructor(options: {
    tx: TransactionManager
    context: ExecutionContext
    ids: IdGenerator
    audit?: AuditService
    permissions?: PermissionRegistry
  }) {
    this.#o = options
  }

  async issue(input: IssueTokenInput): Promise<{ token: string; info: ApiTokenInfo }> {
    const name = String(input.name ?? '').trim()
    if (name.length < 1 || name.length > 100)
      throw new ValidationError(__('Token adı 1-100 karakter olmalı.'), [{ path: 'name', message: __('1-100 karakter') }])
    const abilities = [...new Set((input.abilities ?? []).map((a) => String(a).trim()).filter(Boolean))].sort()
    if (abilities.length === 0)
      throw new ValidationError(__('En az bir kapsam (izin) seçilmeli.'), [{ path: 'abilities', message: __('zorunlu') }])
    if (abilities.length > 500)
      throw new ValidationError(__('En fazla 500 kapsam seçilebilir.'), [{ path: 'abilities', message: __('çok fazla') }])
    const unknown = this.#o.permissions ? abilities.filter((a) => !this.#o.permissions!.has(a)) : []
    if (unknown.length)
      throw new ValidationError(__('Tanımsız izin: {unknown}', { unknown: unknown.slice(0, 5).join(', ') }), [
        { path: 'abilities', message: __('tanımsız izin') },
      ])
    const days = input.expiresInDays ?? 90
    if (!Number.isInteger(days) || days < 1 || days > 730)
      throw new ValidationError(__('Geçerlilik 1-730 gün olmalı.'), [{ path: 'expiresInDays', message: '1-730' }])
    if (!input.userId || !input.companyId) throw new ValidationError(__('Token kullanıcıya ve şirkete bağlı olmalı.'))

    const token = API_TOKEN_PREFIX + randomBytes(32).toString('base64url')
    const now = this.#o.context.now()
    const actor = this.#o.context.current()?.principal
    const row: Row = {
      id: this.#o.ids.next(),
      user_id: input.userId,
      company_id: input.companyId,
      name,
      prefix: token.slice(0, 12),
      abilities: JSON.stringify(abilities),
      expires_at: new Date(now.getTime() + days * DAY_MS).toISOString(),
      last_used_at: null,
      revoked_at: null,
      created_at: now.toISOString(),
      created_by: actor ? (actor.userId ?? actor.id) : null,
    }
    await this.#o.tx.transaction(async (uow) => {
      await uow.connection.run(
        `INSERT INTO core_api_tokens (id, user_id, company_id, name, token_hash, prefix, abilities, expires_at, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          row.id,
          row.user_id,
          row.company_id,
          row.name,
          hashApiToken(token),
          row.prefix,
          row.abilities,
          row.expires_at,
          row.created_at,
          row.created_by,
        ]
      )
      await this.#o.audit?.record({
        action: 'core.api-token.create',
        outcome: 'success',
        resourceType: 'core.api-token',
        resourceId: row.id,
        reason: `${row.user_id}@${row.company_id}: ${abilities.length} kapsam, ${days} gün`,
      })
    })
    return { token, info: toInfo(row) }
  }

  /** Geçerli (iptal edilmemiş, süresi dolmamış) tokenı çözer; son kullanım zamanını dakikada bir günceller. */
  async verify(token: string): Promise<VerifiedToken | undefined> {
    if (typeof token !== 'string' || !TOKEN.test(token)) return undefined
    const row = await this.#o.tx
      .connectionForRead()
      .get<Row>(
        'SELECT id, user_id, company_id, name, prefix, abilities, expires_at, last_used_at, revoked_at, created_at, created_by FROM core_api_tokens WHERE token_hash = ?',
        [hashApiToken(token)]
      )
    if (!row || row.revoked_at) return undefined
    const now = this.#o.context.now()
    if (row.expires_at <= now.toISOString()) return undefined
    if (!row.last_used_at || now.getTime() - new Date(row.last_used_at).getTime() >= TOUCH_INTERVAL_MS) {
      await this.#o.tx
        .transaction((uow) =>
          uow.connection.run('UPDATE core_api_tokens SET last_used_at = ? WHERE id = ?', [now.toISOString(), row.id])
        )
        .catch(() => undefined) // kullanım zamanı en iyi çaba; doğrulamayı bozmaz
    }
    return {
      id: row.id,
      userId: row.user_id,
      companyId: row.company_id,
      abilities: JSON.parse(row.abilities) as string[],
    }
  }

  async list(filter: { userId?: string; companyId?: string } = {}): Promise<ApiTokenInfo[]> {
    const where: string[] = []
    const params: string[] = []
    if (filter.userId) {
      where.push('user_id = ?')
      params.push(filter.userId)
    }
    if (filter.companyId) {
      where.push('company_id = ?')
      params.push(filter.companyId)
    }
    const rows = await this.#o.tx.connectionForRead().all<Row>(
      `SELECT id, user_id, company_id, name, prefix, abilities, expires_at, last_used_at, revoked_at, created_at, created_by
           FROM core_api_tokens ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC, id DESC LIMIT 500`,
      params
    )
    return rows.map(toInfo)
  }

  /**
   * Tokenı iptal eder. `ownerId` verilirse yalnızca o kullanıcının tokenı iptal edilebilir
   * (kullanıcı kendi anahtarını yönetir); verilmezse operatör iptalidir (console).
   */
  async revoke(id: string, ownerId?: string): Promise<void> {
    const now = this.#o.context.now().toISOString()
    await this.#o.tx.transaction(async (uow) => {
      const result = await uow.connection.run(
        `UPDATE core_api_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL ${ownerId ? 'AND user_id = ?' : ''}`,
        ownerId ? [now, id, ownerId] : [now, id]
      )
      if (result.changes === 0) throw new NotFoundError(__('Token bulunamadı ya da zaten iptal edilmiş.'))
      await this.#o.audit?.record({
        action: 'core.api-token.revoke',
        outcome: 'success',
        resourceType: 'core.api-token',
        resourceId: id,
      })
    })
  }

  /** Kullanıcının bütün tokenlarını iptal eder (pasife alma, parola sıfırlama). */
  async revokeAllForUser(userId: string): Promise<number> {
    const now = this.#o.context.now().toISOString()
    const result = await this.#o.tx.transaction((uow) =>
      uow.connection.run('UPDATE core_api_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [
        now,
        userId,
      ])
    )
    return result.changes
  }
}
