/** Hazır iş rolleri: kurulu modüllerin izin kataloğundan, şirkette aynı adla rol yoksa açılır. */
import type { CommandHandlerRegistration, QueryHandlerRegistration } from '@atlas/sdk'
import { AddBusinessRoles, ListMissingBusinessRoles } from '../contracts/index.ts'
import { businessRoles } from '../domain/role-templates.ts'
import type { BaseDeps } from './service.ts'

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
  return { list, add }
}
