import { AuthorizationError, NotFoundError, __ } from '@atlas/kernel'
import type { FileAccess } from '@atlas/sdk'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { TransactionManager } from '@atlas/core-data'
import { prepareImage } from './images.ts'

export interface UserPhotoServiceOptions {
  readonly tx: TransactionManager
  readonly context: ExecutionContext
  /** Şirkete bağlı olmayan dosyalar (`FileService.platformAccess`) */
  readonly files: FileAccess
}

/** Profil resmi (ADR-0066): kullanıcıya aittir, girdiği her şirkette aynıdır. */
export class UserPhotoService {
  readonly #o: UserPhotoServiceOptions

  constructor(options: UserPhotoServiceOptions) {
    this.#o = options
  }

  /** Resmin dosya kimliği; resim değişince değişir. */
  async fileOf(userId: string): Promise<string | undefined> {
    return (await this.#o.tx.connectionForRead().get<{ file_id: string }>('SELECT file_id FROM core_user_photos WHERE user_id = ?', [userId]))?.file_id
  }

  async read(userId: string): Promise<{ readonly mime: string; readonly data: Uint8Array }> {
    const id = await this.fileOf(userId)
    if (!id) throw new NotFoundError(__('Profil resmi bulunamadı.'))
    return this.#o.files.thumbnail(id)
  }

  /** Oturumdaki kullanıcının resmini değiştirir. */
  async save(input: { readonly name: string; readonly data: Uint8Array }): Promise<void> {
    const userId = this.#me()
    const image = await prepareImage(input, { square: true })
    await this.#o.tx.transaction(async ({ connection }) => {
      await this.#clear(userId)
      const file = await this.#o.files.store(image)
      await connection.run('INSERT INTO core_user_photos (user_id, file_id, updated_at) VALUES (?, ?, ?)', [userId, file.id, this.#o.context.now().toISOString()])
    })
  }

  async remove(): Promise<void> {
    const userId = this.#me()
    await this.#o.tx.transaction(() => this.#clear(userId))
  }

  async #clear(userId: string): Promise<void> {
    const old = await this.fileOf(userId)
    if (!old) return
    await this.#o.tx.requireWritable().connection.run('DELETE FROM core_user_photos WHERE user_id = ?', [userId])
    await this.#o.files.hide(old)
  }

  #me(): string {
    const userId = this.#o.context.current()?.principal?.userId
    if (!userId) throw new AuthorizationError(__('Kişisel ayarlar yalnızca kullanıcılar içindir.'))
    return userId
  }
}
