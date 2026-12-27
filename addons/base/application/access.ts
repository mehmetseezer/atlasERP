/**
 * Kullanıcı bazlı yetki (ADR-0036). Sistem yöneticisi her modülde, yetki dağıtma hakkı verilen kullanıcı yalnızca
 * kendisine verilen modüllerde başkalarının izinlerini düzenler; kimse kendi yetkisini değiştiremez.
 */
import { createHash } from 'node:crypto'
import { AuthorizationError, ConflictError, ValidationError, __ } from '@atlas/kernel'
import type { CommandHandlerRegistration, HandlerContext, QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetUserAccess,
  ListUserAccess,
  SetAccessDelegation,
  SetUserAccess,
  type AccessSummaryDto,
  type AccessDetailDto,
} from '../contracts/index.ts'
import {
  ACCESS_MANAGE,
  EVERY_MODULE,
  effectivePermissions,
  isAdminGranted,
  isAssignable,
  isViewing,
  levelOf,
  overrideFor,
  type Effect,
} from '../domain/access.ts'
import { userNotFound } from '../domain/errors.ts'
import type { UserRow } from './ports/identity-store.ts'
import { callerIsAdmin, invalidateAfterCommit, isMemberHere, type BaseDeps } from './service.ts'
import { ID, InputReader, PERMISSION } from './validate.ts'

export interface AccessDeps extends BaseDeps {
  /** Çalışan modüllerin izinleri. */
  readonly permissions: () => ReadonlyArray<{ readonly name: string; readonly owner: string; readonly label?: string }>
  readonly moduleNames: () => Promise<ReadonlyMap<string, string>>
}

type Caller = Pick<HandlerContext, 'principal' | 'companyId'>
type AccessModule = { id: string; name: string; permissions: Array<{ name: string; label: string }> }

const MANAGE = { permission: ACCESS_MANAGE } as const
const MODULE = /^(\*|[a-z][a-z0-9_]*)$/

async function catalogOf(deps: AccessDeps): Promise<AccessModule[]> {
  const names = await deps.moduleNames()
  const modules = new Map<string, AccessModule>()
  for (const p of deps.permissions()) {
    if (!isAssignable(p.name)) continue
    const module = modules.get(p.owner) ?? { id: p.owner, name: names.get(p.owner) ?? p.owner, permissions: [] }
    module.permissions.push({ name: p.name, label: p.label ?? p.name })
    modules.set(p.owner, module)
  }
  return [...modules.values()].sort(
    (a, b) => Number(b.id === 'base') - Number(a.id === 'base') || a.name.localeCompare(b.name, 'tr')
  )
}

/** Kullanıcının bu şirketteki rolleri, kişiye özel izinleri ve dağıtabildiği modüller. */
async function stateOf(deps: AccessDeps, userId: string, companyId: string) {
  const roles: Array<{ name: string; permissions: Set<string> }> = []
  let isSystemAdmin = false
  for (const link of await deps.t.userRoles.find({ user_id: userId, company_id: companyId })) {
    const role = await deps.t.roles.findOne({ id: link.role_id, company_id: companyId })
    if (!role) continue
    if (role.is_system_admin === 1) isSystemAdmin = true
    const permissions = (await deps.t.rolePermissions.find({ role_id: role.id })).map((p) => p.permission)
    roles.push({ name: role.name, permissions: new Set(permissions) })
  }
  roles.sort((a, b) => a.name.localeCompare(b.name, 'tr'))
  const own = { user_id: userId, company_id: companyId }
  const overrides = new Map((await deps.t.userPermissions.find(own)).map((r) => [r.permission, r.effect as Effect]))
  const delegated = (await deps.t.accessDelegates.find(own)).map((r) => r.module).sort()
  const fromRoles = new Set(roles.flatMap((r) => [...r.permissions]))
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([isSystemAdmin, [...fromRoles].sort(), [...overrides].sort()]))
    .digest('hex')
  return { roles, isSystemAdmin, fromRoles, overrides, delegated, fingerprint, granted: effectivePermissions(fromRoles, overrides) }
}

/** Çağıranın yetkilerini dağıtabildiği modüller. */
async function scopeOf(deps: AccessDeps, ctx: Caller): Promise<(module: string) => boolean> {
  if (await callerIsAdmin(deps, ctx)) return () => true
  const userId = ctx.principal?.userId
  if (!userId) return () => false
  const rows = await deps.t.accessDelegates.find({ user_id: userId, company_id: ctx.companyId! })
  const modules = new Set(rows.map((r) => r.module))
  return (module) => modules.has(EVERY_MODULE) || modules.has(module)
}

async function memberOf(deps: AccessDeps, ctx: Caller, userId: string): Promise<UserRow> {
  const user = (await isMemberHere(deps, userId, ctx.companyId)) ? await deps.t.users.findOne({ id: userId }) : undefined
  if (!user) throw userNotFound(userId)
  return user
}

const adminHasAll = () => new ConflictError(__('Sistem yöneticisi bütün izinlere sahiptir; yetkisi kişi bazında düzenlenemez.'))

export function accessHandlers(deps: AccessDeps) {
  const list: QueryHandlerRegistration<Record<string, never>, AccessSummaryDto[]> = {
    query: ListUserAccess,
    access: MANAGE,
    async handle(_input, ctx) {
      const companyId = ctx.companyId!
      const catalog = await catalogOf(deps)
      const known = new Set(catalog.flatMap((m) => m.permissions.map((p) => p.name)))
      const members = new Set((await deps.t.userCompanies.find({ company_id: companyId })).map((m) => m.user_id))
      const users = (await deps.t.users.find({}, { orderBy: [['name', 'asc']] })).filter((u) => members.has(u.id))
      const result: AccessSummaryDto[] = []
      for (const user of users) {
        const state = await stateOf(deps, user.id, companyId)
        result.push({
          userId: user.id,
          name: user.name,
          email: user.email,
          isActive: user.is_active === 1,
          isSystemAdmin: state.isSystemAdmin,
          roles: state.roles.map((r) => r.name),
          modules: catalog.map((m) => ({
            id: m.id,
            name: m.name,
            level: state.isSystemAdmin ? ('full' as const) : levelOf(m.permissions.map((p) => p.name), state.granted),
          })),
          overrides: state.isSystemAdmin
            ? 0
            : [...state.overrides].filter(([p, e]) => known.has(p) && (e === 'allow') !== state.fromRoles.has(p)).length,
          delegated: state.delegated,
        })
      }
      return result
    },
  }

  const get: QueryHandlerRegistration<{ userId: string }, AccessDetailDto> = {
    query: GetUserAccess,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const userId = r.text('userId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { userId }
    },
    async handle(input, ctx) {
      const user = await memberOf(deps, ctx, input.userId)
      const state = await stateOf(deps, user.id, ctx.companyId!)
      const inScope = await scopeOf(deps, ctx)
      const admin = await callerIsAdmin(deps, ctx)
      const locked = state.isSystemAdmin ? 'admin' : ctx.principal?.userId === user.id ? 'self' : null
      return {
        userId: user.id,
        name: user.name,
        email: user.email,
        isActive: user.is_active === 1,
        isSystemAdmin: state.isSystemAdmin,
        roles: state.roles.map((r) => r.name),
        locked,
        canDelegate: admin && !locked,
        delegated: state.delegated,
        fingerprint: state.fingerprint,
        modules: (await catalogOf(deps)).map((m) => {
          const editable = !locked && inScope(m.id)
          return {
            id: m.id,
            name: m.name,
            editable,
            level: state.isSystemAdmin ? 'full' : levelOf(m.permissions.map((p) => p.name), state.granted),
            permissions: m.permissions.map((p) => ({
              ...p,
              resource: p.name.slice(0, p.name.lastIndexOf('.')),
              viewing: isViewing(p.name),
              granted: state.isSystemAdmin || state.granted.has(p.name),
              fromRole: state.isSystemAdmin || state.fromRoles.has(p.name),
              roles: state.roles.filter((r) => r.permissions.has(p.name)).map((r) => r.name),
              editable: editable && (admin || !isAdminGranted(p.name)),
            })),
          }
        }),
      }
    },
  }

  const set: CommandHandlerRegistration<
    { userId: string; fingerprint: string; modules: readonly string[]; permissions: readonly string[] },
    void
  > = {
    command: SetUserAccess,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const userId = r.text('userId', { required: true, pattern: ID }) ?? ''
      const fingerprint = r.text('fingerprint', { required: true, max: 64 }) ?? ''
      const modules = r.list('modules', { pattern: MODULE })
      const permissions = r.list('permissions', { pattern: PERMISSION, max: 5000 })
      r.done()
      return { userId, fingerprint, modules, permissions }
    },
    async handle(input, ctx) {
      const companyId = ctx.companyId!
      const user = await memberOf(deps, ctx, input.userId)
      if (ctx.principal?.userId === user.id) throw new AuthorizationError(__('Kendi yetkilerinizi değiştiremezsiniz.'))
      const inScope = await scopeOf(deps, ctx)
      if (!input.modules.every(inScope)) throw new AuthorizationError(__('Bu modülün yetkilerini düzenleme hakkınız yok.'))
      const state = await stateOf(deps, user.id, companyId)
      if (state.isSystemAdmin) throw adminHasAll()
      if (state.fingerprint !== input.fingerprint)
        throw new ConflictError(__('Bu kullanıcının yetkileri siz düzenlerken değişti. Sayfayı yenileyip tekrar deneyin.'))

      const chosen = new Set(input.modules)
      const modules = (await catalogOf(deps)).filter((m) => chosen.has(m.id))
      const names = modules.flatMap((m) => m.permissions.map((p) => p.name))
      const wanted = new Set(input.permissions)
      const unknown = input.permissions.filter((p) => !names.includes(p))
      if (modules.length !== chosen.size || unknown.length)
        throw new ValidationError(__('Seçilen izinlerden bazıları bu modüllerde yok.'), [
          { path: 'permissions', message: unknown.join(', ') || __('modül çalışmıyor') },
        ])

      const admin = await callerIsAdmin(deps, ctx)
      const given: string[] = []
      const taken: string[] = []
      for (const permission of names) {
        const want = wanted.has(permission)
        const had = state.granted.has(permission)
        if (isAdminGranted(permission) && !admin) {
          if (want !== had) throw new AuthorizationError(__('Modül açıp kapatma iznini yalnızca bir sistem yöneticisi verebilir.'))
          continue
        }
        const next = overrideFor(want, state.fromRoles.has(permission))
        if (next !== state.overrides.get(permission)) {
          const key = { user_id: user.id, company_id: companyId, permission }
          await deps.t.userPermissions.delete(key)
          if (next) await deps.t.userPermissions.insert({ ...key, effect: next })
        }
        if (want !== had) (want ? given : taken).push(permission)
      }
      ctx.audit.resource('user', user.id, {
        ...(given.length ? { granted: { after: given } } : {}),
        ...(taken.length ? { revoked: { after: taken } } : {}),
      })
      invalidateAfterCommit(deps, ctx)
    },
  }

  const delegate: CommandHandlerRegistration<{ userId: string; modules: readonly string[] }, void> = {
    command: SetAccessDelegation,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const userId = r.text('userId', { required: true, pattern: ID }) ?? ''
      const modules = r.list('modules', { pattern: MODULE })
      r.done()
      return { userId, modules: modules.includes(EVERY_MODULE) ? [EVERY_MODULE] : modules }
    },
    async handle(input, ctx) {
      if (!(await callerIsAdmin(deps, ctx)))
        throw new AuthorizationError(__('Yetki dağıtma hakkını yalnızca bir sistem yöneticisi verebilir.'))
      const user = await memberOf(deps, ctx, input.userId)
      const own = { user_id: user.id, company_id: ctx.companyId! }
      const { isSystemAdmin, delegated } = await stateOf(deps, user.id, own.company_id)
      if (isSystemAdmin) throw adminHasAll()
      const running = new Set((await catalogOf(deps)).map((m) => m.id))
      const unknown = input.modules.filter((m) => m !== EVERY_MODULE && !running.has(m))
      if (unknown.length)
        throw new ValidationError(__('Seçilen modül çalışmıyor.'), [{ path: 'modules', message: unknown.join(', ') }])
      // Kapalı modülün kaydı ekranda görünmez; modül yeniden açılınca geçerli olması için korunur.
      const hidden = delegated.filter((m) => m !== EVERY_MODULE && !running.has(m))
      const next = [...input.modules, ...hidden].sort()
      await deps.t.accessDelegates.delete(own)
      for (const module of next) await deps.t.accessDelegates.insert({ ...own, module })
      ctx.audit.resource('user', user.id, { accessDelegation: { before: delegated, after: next } })
      invalidateAfterCommit(deps, ctx)
    },
  }

  return { queries: [list, get], commands: [set, delegate] }
}
