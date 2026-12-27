import { AuthenticationError, __ } from '@atlas/kernel'
import type { QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetCompany,
  GetRole,
  GetUser,
  ListCompanies,
  ListRoles,
  ListUsers,
  ListUsersByRole,
  ListColleagues,
  GetManagerOf,
  type ManagerDto,
  type ColleagueDto,
  type CompanyDto,
  type RoleDto,
  type UserDetailDto,
  type UserDto,
} from '../../contracts/index.ts'
import { companyNotFound, roleNotFound, userNotFound } from '../../domain/errors.ts'
import { callerIsAdmin, isMemberHere, toCompanyDto, toRoleDto, toUserDto, type BaseDeps } from '../service.ts'

const flag = (v: unknown) => v === true || v === 'true' || v === '1'
const id = (v: unknown) => (typeof v === 'string' ? v : '')

export function queryHandlers(deps: BaseDeps) {
  const listCompanies: QueryHandlerRegistration<{ includeInactive?: boolean }, CompanyDto[]> = {
    query: ListCompanies,
    access: { permission: 'base.company.read' },
    async handle(input, ctx) {
      let rows = await deps.t.companies.find(flag(input?.includeInactive) ? {} : { is_active: 1 }, {
        orderBy: [['code', 'asc']],
      })
      if (!(await callerIsAdmin(deps, ctx))) {
        const mine = new Set(
          (
            await deps.t.userCompanies.find({
              user_id: ctx.principal?.userId ?? '',
            })
          ).map((m) => m.company_id)
        )
        rows = rows.filter((r) => mine.has(r.id))
      }
      return rows.map(toCompanyDto)
    },
  }
  const getCompany: QueryHandlerRegistration<{ id?: string }, CompanyDto> = {
    query: GetCompany,
    access: { permission: 'base.company.read' },
    async handle(input, ctx) {
      const companyId = id(input?.id) || ctx.companyId!
      const visible = companyId === ctx.companyId || (await callerIsAdmin(deps, ctx))
      const row = visible ? await deps.t.companies.findOne({ id: companyId }) : undefined
      if (!row) throw companyNotFound(companyId)
      return toCompanyDto(row)
    },
  }
  const listUsers: QueryHandlerRegistration<{ includeInactive?: boolean }, UserDto[]> = {
    query: ListUsers,
    access: { permission: 'base.user.read' },
    async handle(input, ctx) {
      let rows = await deps.t.users.find(flag(input?.includeInactive) ? {} : { is_active: 1 }, {
        orderBy: [['name', 'asc']],
      })
      if (!(await callerIsAdmin(deps, ctx))) {
        const members = new Set((await deps.t.userCompanies.find({ company_id: ctx.companyId! })).map((m) => m.user_id))
        rows = rows.filter((r) => members.has(r.id))
      }
      return Promise.all(rows.map((r) => toUserDto(deps, r)))
    },
  }
  const listColleagues: QueryHandlerRegistration<Record<string, never>, ColleagueDto[]> = {
    query: ListColleagues,
    access: { public: true },
    async handle(_input, ctx) {
      if (!ctx.principal) throw new AuthenticationError(__('Kimlik doğrulaması gerekli.'))
      const members = new Set((await deps.t.userCompanies.find({ company_id: ctx.companyId! })).map((m) => m.user_id))
      const rows = await deps.t.users.find({ is_active: 1 }, { orderBy: [['name', 'asc']] })
      return rows.filter((r) => members.has(r.id)).map((r) => ({ id: r.id, name: r.name }))
    },
  }
  const getUser: QueryHandlerRegistration<{ id: string }, UserDetailDto> = {
    query: GetUser,
    access: { permission: 'base.user.read' },
    async handle(input, ctx) {
      const userId = id(input?.id)
      const visible = (await callerIsAdmin(deps, ctx)) || (await isMemberHere(deps, userId, ctx.companyId))
      const row = visible ? await deps.t.users.findOne({ id: userId }) : undefined
      if (!row) throw userNotFound(userId)
      const access = []
      for (const m of await deps.t.userCompanies.find({ user_id: row.id })) {
        const roleIds = (
          await deps.t.userRoles.find({
            user_id: row.id,
            company_id: m.company_id,
          })
        ).map((r) => r.role_id)
        access.push({
          companyId: m.company_id,
          isDefault: m.is_default === 1,
          roleIds,
        })
      }
      return { ...(await toUserDto(deps, row)), access }
    },
  }
  const listRoles: QueryHandlerRegistration<Record<string, never>, RoleDto[]> = {
    query: ListRoles,
    access: { permission: 'base.role.read' },
    async handle(_input, ctx) {
      const rows = await deps.t.roles.find({ company_id: ctx.companyId! }, { orderBy: [['name', 'asc']] })
      return Promise.all(rows.map((r) => toRoleDto(deps, r)))
    },
  }
  const getRole: QueryHandlerRegistration<{ id: string }, RoleDto> = {
    query: GetRole,
    access: { permission: 'base.role.read' },
    async handle(input, ctx) {
      const row = await deps.t.roles.findOne({
        id: id(input?.id),
        company_id: ctx.companyId!,
      })
      if (!row) throw roleNotFound(id(input?.id))
      return toRoleDto(deps, row)
    },
  }
  const listUsersByRole: QueryHandlerRegistration<{ roleId: string }, UserDto[]> = {
    query: ListUsersByRole,
    access: { permission: 'base.user.read' },
    async handle(input, ctx) {
      const role = await deps.t.roles.findOne({ id: id(input?.roleId), company_id: ctx.companyId! })
      if (!role) throw roleNotFound(id(input?.roleId))
      const userIds = new Set(
        (await deps.t.userRoles.find({ role_id: role.id, company_id: ctx.companyId! })).map((r) => r.user_id)
      )
      const rows = (await deps.t.users.find({ is_active: 1 }, { orderBy: [['name', 'asc']] })).filter((u) =>
        userIds.has(u.id)
      )
      return Promise.all(rows.map((r) => toUserDto(deps, r)))
    },
  }

  const getManagerOf: QueryHandlerRegistration<{ userId: string }, ManagerDto | null> = {
    query: GetManagerOf,
    access: { permission: 'base.user.read' },
    async handle(input, ctx) {
      const userId = id(input?.userId)
      const companyId = ctx.companyId!
      if (!(await deps.t.users.findOne({ id: userId }))) throw userNotFound(userId)
      const roleIds = new Set((await deps.t.userRoles.find({ user_id: userId, company_id: companyId })).map((r) => r.role_id))
      if (roleIds.size === 0) return null
      const roles = await deps.t.roles.find({ company_id: companyId }, { orderBy: [['name', 'asc']] })
      const byId = new Map(roles.map((r) => [r.id, r]))
      const parents = [
        ...new Set(
          roles.filter((r) => roleIds.has(r.id) && r.reports_to_role_id).map((r) => r.reports_to_role_id!)
        ),
      ]
        .map((rid) => byId.get(rid))
        .filter((r): r is NonNullable<typeof r> => !!r)
        .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
      for (const parent of parents) {
        const holders = new Set(
          (await deps.t.userRoles.find({ role_id: parent.id, company_id: companyId })).map((r) => r.user_id)
        )
        holders.delete(userId)
        if (holders.size === 0) continue
        const users = (await deps.t.users.find({ is_active: 1 }, { orderBy: [['name', 'asc']] })).filter((u) =>
          holders.has(u.id)
        )
        const [first, ...rest] = users
        if (!first) continue
        return {
          userId: first.id,
          name: first.name,
          email: first.email,
          source: 'role',
          roleId: parent.id,
          roleName: parent.name,
          alternates: rest.map((u) => u.id),
        }
      }
      return null
    },
  }

  return [getManagerOf, listUsersByRole, listCompanies, getCompany, listUsers, listColleagues, getUser, listRoles, getRole] as const
}
