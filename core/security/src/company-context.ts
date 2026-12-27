import { AuthenticationError, AuthorizationError, type Principal, __ } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'

/**
 * Şirket üyeliği portu (PDF 7.5, ADR-0008). Kimlik verisi Base modülüne
 * aittir; Core bu portu tanımlar, Base uygular.
 */
export interface MembershipStore {
  isMember(principalId: string, companyId: string): Promise<boolean>
  defaultCompanyOf(principalId: string): Promise<string | undefined>
}

/**
 * Company Context çözümü (PDF 3.7 adım 3, 8.7): istenen şirket principal'ın
 * üyesi olduğu bir şirket olmalıdır; aksi halde 403. Şirket istemciden
 * geldiği için asla doğrulanmadan bağlama yazılmaz.
 */
export class CompanyContextResolver {
  readonly #memberships: MembershipStore
  readonly #context: ExecutionContext

  constructor(options: { memberships: MembershipStore; context: ExecutionContext }) {
    this.#memberships = options.memberships
    this.#context = options.context
  }

  async resolve(principal: Principal | undefined, requestedCompanyId: string | undefined): Promise<string> {
    if (!principal) throw new AuthenticationError(__('Şirket bağlamı için kimlik doğrulaması gerekli.'))
    const companyId = requestedCompanyId ?? (await this.#memberships.defaultCompanyOf(principal.id))
    if (!companyId) throw new AuthorizationError(__('Kullanıcının erişebileceği bir şirket yok.'))
    if (principal.kind !== 'system' && !(await this.#memberships.isMember(principal.id, companyId))) {
      throw new AuthorizationError(__('Bu şirkete erişim yetkiniz yok.'), { details: { companyId } })
    }
    return companyId
  }

  /** Principal ve doğrulanmış şirketle bağlam açar (HTTP middleware / worker kullanır). */
  async runAs<T>(
    input: { principal: Principal; companyId?: string; correlationId?: string },
    fn: () => Promise<T> | T
  ): Promise<T> {
    const companyId = await this.resolve(input.principal, input.companyId)
    return this.#context.run(
      {
        principal: input.principal,
        companyId,
        ...(input.correlationId ? { correlationId: input.correlationId } : {}),
      },
      fn
    )
  }
}

/** Testler ve geliştirme için bellek içi üyelik deposu. */
export class InMemoryMembershipStore implements MembershipStore {
  readonly #memberships = new Map<string, string[]>()

  grant(principalId: string, ...companyIds: string[]): this {
    this.#memberships.set(principalId, [...(this.#memberships.get(principalId) ?? []), ...companyIds])
    return this
  }

  async isMember(principalId: string, companyId: string): Promise<boolean> {
    return this.#memberships.get(principalId)?.includes(companyId) ?? false
  }

  async defaultCompanyOf(principalId: string): Promise<string | undefined> {
    return this.#memberships.get(principalId)?.[0]
  }
}
