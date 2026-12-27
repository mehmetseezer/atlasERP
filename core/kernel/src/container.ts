import { ConflictError, InfrastructureError, NotFoundError, Token, __ } from '@atlas/kernel'

export { Token }

export type Lifetime = 'singleton' | 'transient'

export type Provider<T> =
  | { useValue: T }
  | { useFactory: (resolver: Resolver) => T; lifetime?: Lifetime }

export interface Resolver {
  resolve<T>(token: Token<T>): T
  resolveOptional<T>(token: Token<T>): T | undefined
  has(token: Token<unknown>): boolean
}

interface Registration<T> {
  readonly provider: Provider<T>
  readonly owner: string
  instance?: { value: T }
}

/**
 * Token tabanlı DI container (PDF 3.4). String anahtarla serbest kayıt yoktur;
 * her servis tipli bir `Token<T>` ile kaydedilir ve çözülür. Modüller kendi
 * scope'larına kayıt yapar (`createScope`), public servisler kök container'a
 * sahip bilgisiyle yayımlanır ve scope dispose edildiğinde geri alınır.
 */
export class Container implements Resolver {
  readonly #registrations = new Map<symbol, Registration<unknown>>()
  readonly #tokens = new Map<symbol, Token<unknown>>()
  readonly #parent: Container | undefined
  readonly #owner: string
  readonly #resolving = new Set<symbol>()

  constructor(options: { parent?: Container; owner?: string } = {}) {
    this.#parent = options.parent
    this.#owner = options.owner ?? 'core'
  }

  get owner(): string {
    return this.#owner
  }

  register<T>(token: Token<T>, provider: Provider<T>, owner: string = this.#owner): void {
    if (!(token instanceof Token)) {
      throw new InfrastructureError('DI kaydı yalnızca Token ile yapılabilir (string anahtar yok).')
    }
    const existing = this.#registrations.get(token.id)
    if (existing) {
      throw new ConflictError(
        __('{token} zaten "{owner}" tarafından kayıtlı; "{owner2}" yeniden kaydedemez.', { token, owner: existing.owner, owner2: owner })
      )
    }
    this.#registrations.set(token.id, { provider, owner })
    this.#tokens.set(token.id, token)
  }

  /** Bir sahibin bu container'daki tüm kayıtlarını siler (geri alma). */
  unregisterOwner(owner: string): number {
    let removed = 0
    for (const [id, registration] of this.#registrations) {
      if (registration.owner === owner) {
        this.#registrations.delete(id)
        this.#tokens.delete(id)
        removed++
      }
    }
    return removed
  }

  ownerOf(token: Token<unknown>): string | undefined {
    return this.#registrations.get(token.id)?.owner ?? this.#parent?.ownerOf(token)
  }

  has(token: Token<unknown>): boolean {
    return this.#registrations.has(token.id) || (this.#parent?.has(token) ?? false)
  }

  resolve<T>(token: Token<T>): T {
    const registration = this.#registrations.get(token.id) as Registration<T> | undefined
    if (!registration) {
      if (this.#parent) return this.#parent.resolve(token)
      throw new NotFoundError(__('{token} için kayıt bulunamadı.', { token }))
    }
    return this.#instantiate(token, registration)
  }

  resolveOptional<T>(token: Token<T>): T | undefined {
    return this.has(token) ? this.resolve(token) : undefined
  }

  createScope(owner: string): Container {
    return new Container({ parent: this, owner })
  }

  #instantiate<T>(token: Token<T>, registration: Registration<T>): T {
    const { provider } = registration
    if ('useValue' in provider) return provider.useValue
    if (registration.instance) return registration.instance.value
    if (this.#resolving.has(token.id)) {
      throw new InfrastructureError(`${token} çözümlenirken döngüsel bağımlılık tespit edildi.`)
    }
    this.#resolving.add(token.id)
    try {
      const value = provider.useFactory(this)
      if ((provider.lifetime ?? 'singleton') === 'singleton') registration.instance = { value }
      return value
    } finally {
      this.#resolving.delete(token.id)
    }
  }
}
