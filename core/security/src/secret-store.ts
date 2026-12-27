import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'
import type { FieldCipher } from './field-cipher.ts'
import type { AuditService } from './audit.ts'
import type { FieldCrypto, SecretAccess } from '@atlas/sdk'

const NAME = /^[a-z][a-z0-9_-]*\.[a-z0-9][a-z0-9_.-]{0,95}$/

export interface SecretInfo {
  readonly name: string
  readonly companyId: string
  readonly updatedAt: string
  readonly updatedBy: string | null
}

/**
 * Gizli değer kasası (PDF 8.9): entegrasyon parolaları, API anahtarları. Değerler alan
 * şifrelemesiyle (bağlam: şirket + ad) saklanır; listeleme değeri göstermez, değişiklik
 * audit'e yalnızca adıyla yazılır. Adlar `<modül>.<ad>` biçimindedir; modül yalnızca kendi sırlarını okur.
 */
export class SecretStore {
  readonly #o: { tx: TransactionManager; context: ExecutionContext; cipher: FieldCipher; audit?: AuditService }

  constructor(options: { tx: TransactionManager; context: ExecutionContext; cipher: FieldCipher; audit?: AuditService }) {
    this.#o = options
  }

  /** Aktif şirketin sırrı; yoksa platform geneli (company '') sırrına düşer. */
  async get(name: string): Promise<string | undefined> {
    this.#name(name)
    const companyId = this.#o.context.current()?.companyId ?? ''
    const rows = await this.#o.tx
      .connectionForRead()
      .all<{ company_id: string; value: string }>('SELECT company_id, value FROM core_secrets WHERE name = ? AND company_id IN (?, \'\')', [
        name,
        companyId,
      ])
    const row = rows.find((r) => r.company_id === companyId) ?? rows.find((r) => r.company_id === '')
    return row ? this.#o.cipher.decrypt(row.value, `secret:${row.company_id}:${name}`) : undefined
  }

  /** companyId verilmezse aktif şirket; platform geneli için ''. */
  async set(name: string, value: string, companyId?: string): Promise<void> {
    this.#name(name)
    if (typeof value !== 'string' || value.length === 0 || value.length > 8192) throw new ValidationError(__('Sır değeri 1-8192 karakter olmalı.'))
    const company = companyId ?? this.#o.context.current()?.companyId ?? ''
    const actor = this.#o.context.current()?.principal?.id ?? null
    await this.#o.tx.transaction(async (uow) => {
      await uow.connection.run(
        `INSERT INTO core_secrets (company_id, name, value, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (company_id, name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
        [company, name, this.#o.cipher.encrypt(value, `secret:${company}:${name}`), this.#o.context.now().toISOString(), actor]
      )
      await this.#o.audit?.record({ action: 'core.secret.set', outcome: 'success', resourceType: 'core.secret', resourceId: `${company}:${name}` })
    })
  }

  async delete(name: string, companyId?: string): Promise<void> {
    this.#name(name)
    const company = companyId ?? this.#o.context.current()?.companyId ?? ''
    await this.#o.tx.transaction(async (uow) => {
      const r = await uow.connection.run('DELETE FROM core_secrets WHERE company_id = ? AND name = ?', [company, name])
      if (r.changes === 0) throw new NotFoundError(__('Sır bulunamadı: {name}', { name }))
      await this.#o.audit?.record({ action: 'core.secret.delete', outcome: 'success', resourceType: 'core.secret', resourceId: `${company}:${name}` })
    })
  }

  /** Değerleri göstermeden listeler. */
  async list(companyId?: string): Promise<SecretInfo[]> {
    const rows = await this.#o.tx
      .connectionForRead()
      .all<{ company_id: string; name: string; updated_at: string; updated_by: string | null }>(
        `SELECT company_id, name, updated_at, updated_by FROM core_secrets ${companyId !== undefined ? 'WHERE company_id = ?' : ''} ORDER BY company_id, name`,
        companyId !== undefined ? [companyId] : []
      )
    return rows.map((r) => ({ name: r.name, companyId: r.company_id, updatedAt: r.updated_at, updatedBy: r.updated_by }))
  }

  /** Eski anahtarla şifrelenmiş sırları etkin anahtarla yeniden şifreler (atlas key:rotate). */
  async rotate(): Promise<number> {
    return this.#o.tx.transaction(async (uow) => {
      const rows = await uow.connection.all<{ company_id: string; name: string; value: string }>('SELECT company_id, name, value FROM core_secrets')
      let n = 0
      for (const r of rows) {
        if (!this.#o.cipher.needsRotation(r.value)) continue
        const context = `secret:${r.company_id}:${r.name}`
        const value = this.#o.cipher.encrypt(this.#o.cipher.decrypt(r.value, context), context)
        await uow.connection.run('UPDATE core_secrets SET value = ? WHERE company_id = ? AND name = ?', [value, r.company_id, r.name])
        n++
      }
      return n
    })
  }

  #name(name: string): void {
    if (!NAME.test(name)) throw new ValidationError(__('Sır adı "<modül>.<ad>" biçiminde olmalı: "{name}"', { name }))
  }
}

/** Modül adına sır ve alan şifreleme yüzeyi: sırlar ve bağlamlar modül önekiyle sınırlıdır. */
export function protectionFor(owner: string, secrets: SecretStore, cipher: FieldCipher): { secrets: SecretAccess; crypto: FieldCrypto } {
  const own = (name: string) => {
    if (!name.startsWith(`${owner}.`)) throw new ValidationError(__('"{owner}" yalnızca kendi sırlarını okuyup yazabilir: {name}', { owner, name }))
    return name
  }
  const field = (f: string) => {
    if (!f || f.length > 200) throw new ValidationError(__('Alan bağlamı 1-200 karakter olmalı.'))
    return `field:${owner}:${f}`
  }
  return {
    secrets: {
      get: async (name) => secrets.get(own(name)),
      set: async (name, value) => secrets.set(own(name), value),
    },
    crypto: {
      encrypt: (value, f) => cipher.encrypt(value, field(f)),
      decrypt: (value, f) => cipher.decrypt(value, field(f)),
      blindIndex: (value, f) => cipher.blindIndex(value, field(f)),
    },
  }
}

/** Bus ve iş kuyruğu işçisinin beklediği sağlayıcı. */
export class ProtectionProvider {
  readonly #secrets: SecretStore
  readonly #cipher: FieldCipher

  constructor(secrets: SecretStore, cipher: FieldCipher) {
    this.#secrets = secrets
    this.#cipher = cipher
  }

  for(owner: string): { secrets: SecretAccess; crypto: FieldCrypto } {
    return protectionFor(owner, this.#secrets, this.#cipher)
  }

  /**
   * Tekrar koruması için saklanan command sonuçları: sonuç, kaydın açık hâlini (TCKN, IBAN) taşıyabilir.
   * Anahtar yapılandırılmamışsa sonuç olduğu gibi saklanır.
   */
  readonly results = {
    seal: (value: string, field: string) => (this.#cipher.configured ? this.#cipher.encrypt(value, `result:${field}`) : value),
    open: (value: string, field: string) => (this.#cipher.isEncrypted(value) ? this.#cipher.decrypt(value, `result:${field}`) : value),
  }

  /** Şifreli tablo kolonları için kapı. Henüz şifrelenmemiş eski değer olduğu gibi okunur. */
  columns(owner: string) {
    const cipher = this.#cipher
    const { crypto } = this.for(owner)
    return {
      get keyPrefix() {
        return cipher.activePrefix
      },
      seal: crypto.encrypt,
      open: (value: string, field: string) => (cipher.isEncrypted(value) ? crypto.decrypt(value, field) : value),
      index: crypto.blindIndex,
    }
  }
}
