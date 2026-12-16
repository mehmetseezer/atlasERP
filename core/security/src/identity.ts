import { userPrincipal, type Principal } from '@atlas/kernel'

/**
 * Kimlik portu (PDF 7.5, 8.5, ADR-0008). Kullanıcı verisi Base modülüne
 * aittir; Core bu portu tanımlar, Base uygular (Aşama 6 / 9). Oturumdaki
 * kullanıcı kimliği her istekte bu port üzerinden Principal'a çevrilir;
 * kullanıcı bulunamazsa (silinmiş, pasif) istek kimliksiz sayılır.
 */
export interface IdentityStore {
  findPrincipal(userId: string): Promise<Principal | undefined>
}

/** Testler ve geliştirme için bellek içi kimlik deposu. */
export class InMemoryIdentityStore implements IdentityStore {
  readonly #users = new Map<string, Principal>()

  add(userId: string, options: { permissions?: readonly string[] } = {}): this {
    this.#users.set(userId, userPrincipal(userId, { authMethod: 'session', ...options }))
    return this
  }

  remove(userId: string): this {
    this.#users.delete(userId)
    return this
  }

  async findPrincipal(userId: string): Promise<Principal | undefined> {
    return this.#users.get(userId)
  }
}
