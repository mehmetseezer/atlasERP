import { AuthorizationError, ConflictError, ValidationError, __ } from '@atlas/kernel'
import { auditDiff, type AuditChanges, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { CreateRole, UpdateRole, type RoleDto } from '../../contracts/index.ts'
import { roleNotFound } from '../../domain/errors.ts'
import { isAdminGranted, isAssignable } from '../../domain/access.ts'
import { ID, InputReader, PERMISSION } from '../validate.ts'
import { callerIsAdmin, invalidateAfterCommit, toRoleDto, type BaseDeps } from '../service.ts'

type CreateRoleInput = {
  readonly name: string
  readonly description?: string
  readonly reportsToRoleId?: string
  readonly permissions: readonly string[]
}

/** Üst rol aynı şirkette olmalı ve zincir döngü oluşturmamalı (GetManagerOf rol kuralı). */
async function checkReportsTo(deps: BaseDeps, companyId: string, roleId: string | undefined, parentId: string): Promise<void> {
  const roles = await deps.t.roles.find({ company_id: companyId })
  const byId = new Map(roles.map((r) => [r.id, r]))
  if (!byId.has(parentId)) {
    throw new ValidationError(__('Üst rol bu şirkette bulunamadı.'), [{ path: 'reportsToRoleId', message: __('bulunamadı') }])
  }
  let cursor: string | null | undefined = parentId
  for (let depth = 0; cursor && depth <= roles.length; depth++) {
    if (cursor === roleId) {
      throw new ValidationError(__('Rol kendisine ya da alt rolüne bağlanamaz.'), [{ path: 'reportsToRoleId', message: __('döngü') }])
    }
    cursor = byId.get(cursor)?.reports_to_role_id
  }
}

/** Yetki dağıtma hakkı rolle verilmez; kurulumun tamamını etkileyen izni role yalnızca sistem yöneticisi ekler. */
async function checkPermissions(deps: BaseDeps, ctx: HandlerContext, added: readonly string[]): Promise<void> {
  const personal = added.filter((p) => !isAssignable(p))
  if (personal.length)
    throw new ValidationError(__('Yetki dağıtma hakkı rolle verilemez; Yetki yönetimi ekranından kişiye verilir.'), [
      { path: 'permissions', message: personal.join(', ') },
    ])
  if (added.some(isAdminGranted) && !(await callerIsAdmin(deps, ctx)))
    throw new AuthorizationError(__('Modül açıp kapatma iznini yalnızca bir sistem yöneticisi verebilir.'))
}

export function createRoleHandler(deps: BaseDeps): CommandHandlerRegistration<CreateRoleInput, RoleDto> {
  return {
    command: CreateRole,
    access: { permission: 'base.role.manage' },
    validate(input) {
      const r = new InputReader(input)
      const name = r.text('name', { required: true, max: 80 }) ?? ''
      const description = r.text('description', { max: 500 })
      const reportsToRoleId = r.text('reportsToRoleId', { pattern: ID })
      const permissions = r.list('permissions', { pattern: PERMISSION, max: 5000 })
      r.done()
      return { name, ...(description ? { description } : {}), ...(reportsToRoleId ? { reportsToRoleId } : {}), permissions }
    },
    async handle(input, ctx) {
      const companyId = ctx.companyId!
      await checkPermissions(deps, ctx, input.permissions)
      if (input.reportsToRoleId) await checkReportsTo(deps, companyId, undefined, input.reportsToRoleId)
      if (await deps.t.roles.findOne({ company_id: companyId, name: input.name })) {
        throw new ConflictError(__('"{name}" adlı bir rol zaten var.', { name: input.name }))
      }
      const nowIso = ctx.now().toISOString()
      const row = {
        id: ctx.newId(),
        company_id: companyId,
        name: input.name,
        description: input.description ?? '',
        template_key: '',
        is_system_admin: 0,
        reports_to_role_id: input.reportsToRoleId ?? null,
        version: 1,
        created_at: nowIso,
        updated_at: nowIso,
      }
      await deps.t.roles.insert(row)
      for (const permission of input.permissions) await deps.t.rolePermissions.insert({ role_id: row.id, permission })
      ctx.audit.resource('role', row.id, {
        permissions: { after: input.permissions },
      })
      return toRoleDto(deps, row)
    },
  }
}

type UpdateRoleInput = {
  readonly id: string
  readonly version: number
  readonly name?: string
  readonly description?: string
  /** '' üst rolü kaldırır. */
  readonly reportsToRoleId?: string
  readonly permissions?: readonly string[]
}

export function updateRoleHandler(deps: BaseDeps): CommandHandlerRegistration<UpdateRoleInput, RoleDto> {
  return {
    command: UpdateRole,
    access: { permission: 'base.role.manage' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const name = r.text('name', { max: 80 })
      const description = r.text('description', { max: 500 })
      const hasParent = input !== null && typeof input === 'object' && 'reportsToRoleId' in input
      const reportsToRoleId = hasParent ? (r.text('reportsToRoleId', { pattern: ID }) ?? '') : undefined
      const hasPermissions = input !== null && typeof input === 'object' && 'permissions' in input
      const permissions = hasPermissions ? r.list('permissions', { pattern: PERMISSION, max: 5000 }) : undefined
      if (name === '') r.issues.push({ path: 'name', message: __('boş olamaz') })
      r.done()
      return {
        id,
        version,
        ...(name ? { name } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(reportsToRoleId !== undefined ? { reportsToRoleId } : {}),
        ...(permissions ? { permissions } : {}),
      }
    },
    async handle(input, ctx) {
      const before = await deps.t.roles.findOne({
        id: input.id,
        company_id: ctx.companyId!,
      })
      if (!before) throw roleNotFound(input.id)
      if (before.is_system_admin === 1 && input.permissions) {
        throw new ValidationError(__('Sistem yöneticisi rolü bütün izinlere sahiptir; izinleri düzenlenemez.'), [
          { path: 'permissions', message: __('sistem yöneticisi rolü') },
        ])
      }
      if (
        input.name &&
        input.name !== before.name &&
        (await deps.t.roles.findOne({
          company_id: before.company_id,
          name: input.name,
        }))
      ) {
        throw new ConflictError(__('"{name}" adlı bir rol zaten var.', { name: input.name }))
      }
      if (input.reportsToRoleId) await checkReportsTo(deps, before.company_id, before.id, input.reportsToRoleId)
      const patch = {
        name: input.name ?? before.name,
        description: input.description ?? before.description,
        reports_to_role_id:
          input.reportsToRoleId === undefined ? before.reports_to_role_id : input.reportsToRoleId || null,
        updated_at: ctx.now().toISOString(),
      }
      const version = await deps.t.roles.updateVersioned({ id: input.id }, input.version, patch)
      let changes: AuditChanges = auditDiff(before, { ...before, ...patch }, ['name', 'description', 'reports_to_role_id'])
      if (input.permissions) {
        const previous = (await deps.t.rolePermissions.find({ role_id: input.id })).map((p) => p.permission).sort()
        await checkPermissions(deps, ctx, input.permissions.filter((p) => !previous.includes(p)))
        await deps.t.rolePermissions.delete({ role_id: input.id })
        for (const permission of input.permissions)
          await deps.t.rolePermissions.insert({
            role_id: input.id,
            permission,
          })
        changes = {
          ...changes,
          permissions: {
            before: previous,
            after: [...input.permissions].sort(),
          },
        }
      }
      ctx.audit.resource('role', input.id, changes)
      invalidateAfterCommit(deps, ctx)
      return toRoleDto(deps, { ...before, ...patch, version })
    },
  }
}
