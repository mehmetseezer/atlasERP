import { ConflictError, userPrincipal, type Principal, __ } from '@atlas/kernel'
import type { IdentityCompany, IdentityProvider, IdentityUser } from '@atlas/sdk'
import type { Authorizer } from './authorization.ts'
import type { MembershipStore } from './company-context.ts'
import type { IdentityStore } from './identity.ts'

/** Sağlayıcının "bütün izinler" işareti (sistem yöneticisi rolü). */
export const ALL_PERMISSIONS = '*'

export interface IdentityBridgeOptions {
  /** Açıkça verilen depolar her zaman önceliklidir (testler). */
  readonly overrides?: { identities?: IdentityStore; memberships?: MembershipStore; authorizer?: Authorizer }
  /** Sağlayıcı yokken kullanılan depolar. */
  readonly fallback: { identities: IdentityStore; memberships: MembershipStore }
  /**
   * YALNIZCA GELİŞTİRME: bu kimlikle giren kullanıcı kayıtlı bütün izinlere
   * sahiptir; sağlayıcı varsa bütün etkin şirketlere, yoksa `companyId`'ye üyedir.
   */
  readonly dev?: { userId: string; companyId: string; permissions: () => readonly string[] }
}

/**
 * Core kimlik portlarını (IdentityStore, MembershipStore, Authorizer) tek
 * sağlayıcıya bağlayan köprü (PDF 7.5, 8.6, ADR-0008). Base modülü
 * `ctx.identity.provide()` ile sağlayıcı olur; o zamana kadar bellek içi
 * depolar kullanılır.
 *
 * Yetki şirket bazındadır: aynı kullanıcı iki şirkette farklı rollerle
 * çalışır (Base kabul kriteri 2). Principal üzerinde izin listesi varsa
 * (sistem, geliştirici, testler) önce ona bakılır.
 */
export class IdentityBridge implements IdentityStore, MembershipStore, Authorizer {
  readonly #o: IdentityBridgeOptions
  #provider: { owner: string; provider: IdentityProvider } | undefined

  constructor(options: IdentityBridgeOptions) {
    this.#o = options
  }

  provide(owner: string, provider: IdentityProvider): void {
    if (this.#provider && this.#provider.owner !== owner) {
      throw new ConflictError(__('Kimlik sağlayıcı zaten "{owner}" modülü tarafından bağlanmış.', { owner: this.#provider.owner }))
    }
    this.#provider = { owner, provider }
  }

  removeOwner(owner: string): void {
    if (this.#provider?.owner === owner) this.#provider = undefined
  }

  get hasProvider(): boolean {
    return this.#provider !== undefined
  }

  async findPrincipal(userId: string): Promise<Principal | undefined> {
    const o = this.#o
    if (o.overrides?.identities) return o.overrides.identities.findPrincipal(userId)
    if (o.dev && userId === o.dev.userId) return userPrincipal(userId, { authMethod: 'session', permissions: o.dev.permissions() })
    const provider = this.#provider?.provider
    if (!provider) return o.fallback.identities.findPrincipal(userId)
    const user = await provider.findUser(userId)
    return user?.isActive ? userPrincipal(user.id, { authMethod: 'session' }) : undefined
  }

  async isMember(principalId: string, companyId: string): Promise<boolean> {
    const o = this.#o
    if (o.overrides?.memberships) return o.overrides.memberships.isMember(principalId, companyId)
    const provider = this.#provider?.provider
    if (o.dev && principalId === o.dev.userId) {
      return provider ? (await provider.companies()).some((c) => c.id === companyId) : companyId === o.dev.companyId
    }
    return provider ? provider.isMember(principalId, companyId) : o.fallback.memberships.isMember(principalId, companyId)
  }

  async defaultCompanyOf(principalId: string): Promise<string | undefined> {
    const o = this.#o
    if (o.overrides?.memberships) return o.overrides.memberships.defaultCompanyOf(principalId)
    const provider = this.#provider?.provider
    if (o.dev && principalId === o.dev.userId) return provider ? (await provider.companies())[0]?.id : o.dev.companyId
    return provider ? (await provider.companiesOf(principalId))[0]?.id : o.fallback.memberships.defaultCompanyOf(principalId)
  }

  async can(principal: Principal, permission: string, companyId?: string): Promise<boolean> {
    if (this.#o.overrides?.authorizer) return this.#o.overrides.authorizer.can(principal, permission, companyId)
    if (principal.kind === 'system') return true
    // Etkin izinler = rol izinleri ∩ token ability'leri (PDF 8.6).
    if (principal.tokenAbilities && !principal.tokenAbilities.includes(permission)) return false
    if (principal.permissions?.includes(permission)) return true
    const provider = this.#provider?.provider
    if (!provider || principal.kind !== 'user' || !principal.userId || !companyId) return false
    const granted = await provider.permissionsOf(principal.userId, companyId)
    return granted.includes(permission) || granted.includes(ALL_PERMISSIONS)
  }

  /** Kabuk için kullanıcı bilgisi (ad, e-posta). */
  async user(userId: string): Promise<IdentityUser | undefined> {
    return this.#provider?.provider.findUser(userId)
  }

  async findUserByEmail(email: string): Promise<IdentityUser | undefined> {
    return this.#provider?.provider.findUserByEmail(email)
  }

  async findMember(handle: string, companyId: string): Promise<IdentityUser | undefined> {
    return this.#provider?.provider.findMember?.(handle, companyId)
  }

  /** Şirket değiştirici için kullanıcının şirketleri. */
  async companiesOf(userId: string): Promise<readonly IdentityCompany[]> {
    const provider = this.#provider?.provider
    if (!provider) return []
    if (this.#o.dev && userId === this.#o.dev.userId) return provider.companies()
    return provider.companiesOf(userId)
  }

  /** Şirket bazında zamanlanmış işler için etkin şirketler. */
  async companies(): Promise<readonly string[]> {
    return ((await this.#provider?.provider.companies()) ?? []).map((c) => c.id)
  }
}
