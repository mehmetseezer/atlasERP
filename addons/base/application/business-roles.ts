/**
 * Hazır iş rolleri: kurulu modüllerin izin kataloğundan, şirkette aynı adla rol yoksa açılır. Açılmış role sonradan gelen
 * izin (yeni modül, genişleyen şablon) kendiliğinden eklenmez; eksik rol kaydında gösterilir ve kullanıcı ekler.
 */
import { ConflictError, __ } from '@atlas/kernel'
import type { CommandHandlerRegistration, QueryHandlerRegistration } from '@atlas/sdk'
import { AddBusinessRoles, CompleteBusinessRole, ListBusinessRoleGaps, ListMissingBusinessRoles, type BusinessRoleGapDto, type RoleDto } from '../contracts/index.ts'
import { roleNotFound } from '../domain/errors.ts'
import { businessRoles } from '../domain/role-templates.ts'
import { invalidateAfterCommit, toRoleDto, type BaseDeps } from './service.ts'
import { ID, InputReader } from './validate.ts'

const MANAGE = { permission: 'base.role.manage' } as const

export function businessRoleHandlers(deps: BaseDeps, installed: () => readonly string[]) {
  const missing = async (companyId: string) => {
    const names = new Set((await deps.t.roles.find({ company_id: companyId })).map((r) => r.name))
    return businessRoles(installed()).filter((r) => !names.has(r.name))
  }
  const list: QueryHandlerRegistration<Record<string, never>, readonly string[]> = {
    query: ListMissingBusinessRoles,
    access: MANAGE,
    handle: async (_input, ctx) => (await missing(ctx.companyId!)).map((r) => r.name),
  }
  const add: CommandHandlerRegistration<Record<string, never>, readonly string[]> = {
    command: AddBusinessRoles,
    access: MANAGE,
    async handle(_input, ctx) {
      const nowIso = ctx.now().toISOString()
      const roles = await missing(ctx.companyId!)
      for (const { name, description, permissions } of roles) {
        const id = ctx.newId()
        await deps.t.roles.insert({
          id,
          company_id: ctx.companyId!,
          name,
          description,
          template_key: '',
          is_system_admin: 0,
          reports_to_role_id: null,
          version: 1,
          created_at: nowIso,
          updated_at: nowIso,
        })
        for (const permission of permissions) await deps.t.rolePermissions.insert({ role_id: id, permission })
        ctx.audit.resource('role', id, { permissions: { after: permissions } })
      }
      return roles.map((r) => r.name)
    },
  }
  const gapsOf = async (companyId: string): Promise<BusinessRoleGapDto[]> => {
    const templates = new Map(businessRoles(installed()).map((r) => [r.name, r.permissions]))
    const out: BusinessRoleGapDto[] = []
    for (const role of await deps.t.roles.find({ company_id: companyId, is_system_admin: 0 })) {
      const template = templates.get(role.name)
      if (!template) continue
      const has = new Set((await deps.t.rolePermissions.find({ role_id: role.id })).map((p) => p.permission))
      const permissions = template.filter((p) => !has.has(p))
      if (permissions.length) out.push({ roleId: role.id, permissions })
    }
    return out
  }
  const gaps: QueryHandlerRegistration<Record<string, never>, readonly BusinessRoleGapDto[]> = {
    query: ListBusinessRoleGaps,
    access: MANAGE,
    handle: async (_input, ctx) => gapsOf(ctx.companyId!),
  }
  const complete: CommandHandlerRegistration<{ id: string; version: number }, RoleDto> = {
    command: CompleteBusinessRole,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id, version }
    },
    async handle({ id, version }, ctx) {
      const role = await deps.t.roles.findOne({ id, company_id: ctx.companyId! })
      if (!role) throw roleNotFound(id)
      const gap = (await gapsOf(ctx.companyId!)).find((g) => g.roleId === id)
      if (!gap) throw new ConflictError(__('Bu rolde hazır şablona göre eksik izin yok.'))
      const patch = { updated_at: ctx.now().toISOString() }
      const next = await deps.t.roles.updateVersioned({ id }, version, patch)
      const before = (await deps.t.rolePermissions.find({ role_id: id })).map((p) => p.permission).sort()
      for (const permission of gap.permissions) await deps.t.rolePermissions.insert({ role_id: id, permission })
      ctx.audit.resource('role', id, { permissions: { before, after: [...before, ...gap.permissions].sort() } })
      invalidateAfterCommit(deps, ctx)
      return toRoleDto(deps, { ...role, ...patch, version: next })
    },
  }
  return { list, add, gaps, complete }
}
