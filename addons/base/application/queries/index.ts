import type { QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetCompany,
  GetRole,
  GetUser,
  ListCompanies,
  ListRoles,
  ListUsers,
  type CompanyDto,
  type RoleDto,
  type UserDetailDto,
  type UserDto,
} from '../../contracts/index.ts'
import { companyNotFound, roleNotFound, userNotFound } from '../../domain/errors.ts'
import { toCompanyDto, toRoleDto, toUserDto, type BaseDeps } from '../service.ts'

const flag = (v: unknown) => v === true || v === 'true' || v === '1'
const id = (v: unknown) => (typeof v === 'string' ? v : '')

export function queryHandlers(deps: BaseDeps) {
  const listCompanies: QueryHandlerRegistration<{ includeInactive?: boolean }, CompanyDto[]> = {
    query: ListCompanies,
    access: { permission: 'base.company.read' },
    async handle(input) {
      const rows = await deps.t.companies.find(flag(input?.includeInactive) ? {} : { is_active: 1 }, { orderBy: [['code', 'asc']] })
      return rows.map(toCompanyDto)
    },
  }
  const getCompany: QueryHandlerRegistration<{ id?: string }, CompanyDto> = {
    query: GetCompany,
    access: { permission: 'base.company.read' },
    async handle(input, ctx) {
      const companyId = id(input?.id) || ctx.companyId!
      const row = await deps.t.companies.findOne({ id: companyId })
      if (!row) throw companyNotFound(companyId)
      return toCompanyDto(row)
    },
  }
  const listUsers: QueryHandlerRegistration<{ includeInactive?: boolean }, UserDto[]> = {
    query: ListUsers,
    access: { permission: 'base.user.read' },
    async handle(input) {
      const rows = await deps.t.users.find(flag(input?.includeInactive) ? {} : { is_active: 1 }, { orderBy: [['name', 'asc']] })
      return Promise.all(rows.map((r) => toUserDto(deps, r)))
    },
  }
  const getUser: QueryHandlerRegistration<{ id: string }, UserDetailDto> = {
    query: GetUser,
    access: { permission: 'base.user.read' },
    async handle(input) {
      const row = await deps.t.users.findOne({ id: id(input?.id) })
      if (!row) throw userNotFound(id(input?.id))
      const access = []
      for (const m of await deps.t.userCompanies.find({ user_id: row.id })) {
        const roleIds = (await deps.t.userRoles.find({ user_id: row.id, company_id: m.company_id })).map((r) => r.role_id)
        access.push({ companyId: m.company_id, isDefault: m.is_default === 1, roleIds })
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
      const row = await deps.t.roles.findOne({ id: id(input?.id), company_id: ctx.companyId! })
      if (!row) throw roleNotFound(id(input?.id))
      return toRoleDto(deps, row)
    },
  }
  return [listCompanies, getCompany, listUsers, getUser, listRoles, getRole] as const
}
