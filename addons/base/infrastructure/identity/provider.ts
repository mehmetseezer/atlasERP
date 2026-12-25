import type { IdentityCompany, IdentityProvider, IdentityUser } from '@atlas/sdk'
import { ACCESS_MANAGE, effectivePermissions, type Effect } from '../../domain/access.ts'
import {
  normalizeEmail,
  type BaseTables,
  type CompanyRow,
  type PermissionCache,
  type UserRow,
} from '../../application/ports/identity-store.ts'

/** Sistem yöneticisi rolü bütün izinlere sahiptir (sonradan kurulan modüllerinkiler dahil). */
export const ALL_PERMISSIONS = '*'

const toUser = (row: UserRow): IdentityUser => ({
  id: row.id,
  name: row.name,
  email: row.email,
  isActive: row.is_active === 1,
  locale: row.locale,
})
const toCompany = (row: CompanyRow): IdentityCompany => ({
  id: row.id,
  name: row.trade_name || row.legal_name,
})

/**
 * Core kimlik portunun Base uygulaması (ADR-0008). İzinler her istekte
 * birçok kez sorulduğundan (menü, route, bus) kullanıcı+şirket bazında
 * önbelleğe alınır; rol, üyelik ya da kullanıcı değiştiren komutlar
 * commit sonrası `invalidate()` çağırır; ayrı süreçler için kısa TTL vardır.
 */
export class BaseIdentityProvider implements IdentityProvider, PermissionCache {
  readonly #t: BaseTables
  readonly #permissions = new Map<string, { list: readonly string[]; at: number }>()
  readonly #ttlMs: number

  /** TTL: ayrı worker süreci HTTP sürecindeki temizliği görmez; değişiklik en geç bu sürede yansır. */
  constructor(tables: BaseTables, options: { ttlMs?: number } = {}) {
    this.#t = tables
    this.#ttlMs = options.ttlMs ?? 30_000
  }

  invalidate(): void {
    this.#permissions.clear()
  }

  async findUser(userId: string): Promise<IdentityUser | undefined> {
    const row = await this.#t.users.findOne({ id: userId })
    return row ? toUser(row) : undefined
  }

  async findUserByEmail(email: string): Promise<IdentityUser | undefined> {
    const row = await this.#t.users.findOne({
      email_normalized: normalizeEmail(email),
    })
    return row ? toUser(row) : undefined
  }

  async findMember(handle: string, companyId: string): Promise<IdentityUser | undefined> {
    const found = await this.#t.users.select({ where: { email_normalized: { startsWith: `${handle.toLowerCase()}@` }, is_active: 1 } })
    const members = []
    for (const user of found) if (await this.isMember(user.id, companyId)) members.push(user)
    return members.length === 1 ? toUser(members[0]!) : undefined
  }

  async companiesOf(userId: string): Promise<readonly IdentityCompany[]> {
    const memberships = await this.#t.userCompanies.find({ user_id: userId })
    const result: Array<IdentityCompany & { isDefault: boolean }> = []
    for (const m of memberships) {
      const company = await this.#t.companies.findOne({
        id: m.company_id,
        is_active: 1,
      })
      if (company) result.push({ ...toCompany(company), isDefault: m.is_default === 1 })
    }
    result.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name, 'tr'))
    return result.map(({ id, name }) => ({ id, name }))
  }

  async isMember(userId: string, companyId: string): Promise<boolean> {
    if (
      !(await this.#t.userCompanies.findOne({
        user_id: userId,
        company_id: companyId,
      }))
    )
      return false
    return (await this.#t.companies.findOne({ id: companyId, is_active: 1 })) !== undefined
  }

  async permissionsOf(userId: string, companyId: string): Promise<readonly string[]> {
    const key = `${userId}|${companyId}`
    const cached = this.#permissions.get(key)
    if (cached && Date.now() - cached.at < this.#ttlMs) return cached.list
    let permissions = new Set<string>()
    if (await this.isMember(userId, companyId)) {
      for (const link of await this.#t.userRoles.find({
        user_id: userId,
        company_id: companyId,
      })) {
        const role = await this.#t.roles.findOne({
          id: link.role_id,
          company_id: companyId,
        })
        if (!role) continue
        if (role.is_system_admin === 1) permissions.add(ALL_PERMISSIONS)
        for (const p of await this.#t.rolePermissions.find({
          role_id: role.id,
        }))
          permissions.add(p.permission)
      }
      // Sistem yöneticisi kişi bazında kısıtlanamaz.
      if (!permissions.has(ALL_PERMISSIONS)) {
        const own = { user_id: userId, company_id: companyId }
        const overrides = await this.#t.userPermissions.find(own)
        permissions = effectivePermissions(permissions, new Map(overrides.map((r) => [r.permission, r.effect as Effect])))
        // Yetki dağıtma hakkı rolden gelmez, yalnızca kişiye verilen modüllerden doğar.
        if ((await this.#t.accessDelegates.count(own)) > 0) permissions.add(ACCESS_MANAGE)
        else permissions.delete(ACCESS_MANAGE)
      }
    }
    const list = Object.freeze([...permissions].sort())
    this.#permissions.set(key, { list, at: Date.now() })
    return list
  }

  async companies(): Promise<readonly IdentityCompany[]> {
    const rows = await this.#t.companies.find({ is_active: 1 }, { orderBy: [['code', 'asc']] })
    return rows.map(toCompany)
  }
}
