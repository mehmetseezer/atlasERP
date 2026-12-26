import { randomBytes } from 'node:crypto'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'

export interface PublicLink {
  readonly companyId: string
  readonly resourceType: string
  readonly resourceId: string
}

/** 192 bit; URL'de kaçış istemeyen base64url */
const TOKEN = /^[A-Za-z0-9_-]{32}$/

/**
 * Dışarıya açık bağlantıların anahtarları (ADR-0042). Anahtar zaten herkese verilen bir adres olduğu için düz saklanır;
 * gücü tahmin edilememesindedir. Şirket bağlamı olmayan istekte anahtar şirketi belirler.
 */
export class PublicLinkService {
  readonly #tx: TransactionManager
  readonly #context: ExecutionContext

  constructor(options: { readonly tx: TransactionManager; readonly context: ExecutionContext }) {
    this.#tx = options.tx
    this.#context = options.context
  }

  async issue(resourceType: string, resourceId: string): Promise<string> {
    const companyId = this.#context.requireCompanyId()
    const token = randomBytes(24).toString('base64url')
    await this.#tx.transaction(async () => {
      const { connection } = this.#tx.requireWritable()
      await connection.run('DELETE FROM core_public_links WHERE company_id = ? AND resource_type = ? AND resource_id = ?', [companyId, resourceType, resourceId])
      await connection.run('INSERT INTO core_public_links (token, company_id, resource_type, resource_id, created_at) VALUES (?, ?, ?, ?, ?)', [
        token,
        companyId,
        resourceType,
        resourceId,
        this.#context.now().toISOString(),
      ])
    })
    return token
  }

  async revoke(resourceType: string, resourceId: string): Promise<void> {
    const companyId = this.#context.requireCompanyId()
    await this.#tx.transaction(async () => {
      await this.#tx
        .requireWritable()
        .connection.run('DELETE FROM core_public_links WHERE company_id = ? AND resource_type = ? AND resource_id = ?', [companyId, resourceType, resourceId])
    })
  }

  /** Anahtarın kaydı; yalnızca istenen kayıt türünde. */
  async resolve(resourceType: string, token: string): Promise<PublicLink | undefined> {
    if (!TOKEN.test(token)) return undefined
    const row = await this.#tx
      .connectionForRead()
      .get<{ company_id: string; resource_id: string }>('SELECT company_id, resource_id FROM core_public_links WHERE token = ? AND resource_type = ?', [token, resourceType])
    return row && { companyId: row.company_id, resourceType, resourceId: row.resource_id }
  }
}
