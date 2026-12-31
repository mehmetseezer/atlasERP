import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { AddBusinessRoles, CompleteBusinessRole, CreateRole, GetRole, ListBusinessRoleGaps, ListMissingBusinessRoles, ListRoles, UpdateRole, type RoleDto } from '../../../contracts/index.ts'
import { formFailure, list, str, type FormFailure } from '../form-errors.ts'

/** İzin kataloğu modül bazında gruplanır; grup başlığı modülün adıdır. */
export interface PermissionCatalog {
  readonly permissions: () => ReadonlyArray<{ readonly name: string; readonly owner: string; readonly label?: string }>
  readonly moduleNames: () => Promise<ReadonlyMap<string, string>>
}

async function groups(catalog: PermissionCatalog, selected: readonly string[]) {
  const names = await catalog.moduleNames()
  const chosen = new Set(selected)
  const byOwner = new Map<string, Array<{ name: string; label: string; checked: boolean }>>()
  for (const p of catalog.permissions()) {
    const items = byOwner.get(p.owner) ?? []
    items.push({
      name: p.name,
      label: p.label ?? p.name,
      checked: chosen.has(p.name),
    })
    byOwner.set(p.owner, items)
  }
  return [...byOwner.entries()]
    .sort(([a], [b]) => (a === 'base' ? -1 : b === 'base' ? 1 : a.localeCompare(b)))
    .map(([owner, items]) => ({
      owner,
      label: names.get(owner) ?? owner,
      items,
      selected: items.filter((i) => i.checked).length,
    }))
}

/** Rol ekranları; izin kataloğu kayıt anında Core'dan okunur. */
export function roleControllers(catalog: PermissionCatalog) {
  async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
    const roles = await ctx.queries.ask(ListRoles, {})
    const canManage = await ctx.can('base.role.manage')
    return respond.view('base::roles/index', {
      roles,
      canManage,
      gaps: canManage ? Object.fromEntries((await ctx.queries.ask(ListBusinessRoleGaps, {})).map((g) => [g.roleId, g.permissions.length])) : {},
      templates: canManage ? await ctx.queries.ask(ListMissingBusinessRoles, {}) : [],
      links: {
        templates: ctx.url('roles.templates'),
        create: ctx.url('roles.new'),
        show: (id: string) => ctx.url('roles.show', { id }),
      },
    })
  }

  async function addTemplates(ctx: HttpRequestContext): Promise<HttpResponse> {
    await ctx.commands.dispatch(AddBusinessRoles, {})
    return respond.redirect(ctx.url('roles.index'))
  }

  async function form(
    ctx: HttpRequestContext,
    data: {
      role?: RoleDto
      values: { name: string; description: string; reportsToRoleId: string; permissions: string[] }
    },
    extra: { failure?: FormFailure; saved?: string; canManage: boolean },
    status?: number
  ) {
    const action = data.role ? ctx.url('roles.update', { id: data.role.id }) : ctx.url('roles.store')
    const roles = await ctx.queries.ask(ListRoles, {})
    const gap = data.role && extra.canManage ? (await ctx.queries.ask(ListBusinessRoleGaps, {})).find((g) => g.roleId === data.role!.id) : undefined
    const labels = new Map(catalog.permissions().map((p) => [p.name, p.label ?? p.name]))
    return respond.view(
      'base::roles/form',
      {
        ...data,
        ...extra,
        parentOptions: roles.filter((r) => r.id !== data.role?.id).map((r) => ({ value: r.id, label: r.name })),
        groups: await groups(catalog, data.values.permissions),
        missing: gap ? gap.permissions.map((p) => labels.get(p) ?? p) : [],
        links: { index: ctx.url('roles.index'), action, complete: data.role ? ctx.url('roles.complete', { id: data.role.id }) : '' },
      },
      status
    )
  }

  const values = (ctx: HttpRequestContext) => ({
    name: str(ctx.body.name),
    description: str(ctx.body.description),
    reportsToRoleId: str(ctx.body.reportsToRoleId),
    permissions: list(ctx.body.permissions),
  })

  async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
    return form(ctx, { values: { name: '', description: '', reportsToRoleId: '', permissions: [] } }, { canManage: true })
  }

  async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
    const v = values(ctx)
    try {
      const { reportsToRoleId, ...rest } = v
      const role = await ctx.commands.dispatch(CreateRole, { ...rest, ...(reportsToRoleId ? { reportsToRoleId } : {}) })
      return respond.redirect(`${ctx.url('roles.show', { id: role.id })}?saved=1`)
    } catch (error) {
      return form(ctx, { values: v }, { failure: formFailure(error), canManage: true }, 422)
    }
  }

  async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
    const role = await ctx.queries.ask(GetRole, { id: ctx.params.id! })
    return form(
      ctx,
      {
        role,
        values: {
          name: role.name,
          description: role.description,
          reportsToRoleId: role.reportsToRoleId ?? '',
          permissions: [...role.permissions],
        },
      },
      {
        canManage: await ctx.can('base.role.manage'),
        ...(ctx.query.saved === '1' ? { saved: __('Rol kaydedildi.') } : {}),
      }
    )
  }

  async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
    const id = ctx.params.id!
    const v = values(ctx)
    const role = await ctx.queries.ask(GetRole, { id })
    try {
      await ctx.commands.dispatch(UpdateRole, {
        id,
        version: Number(ctx.body.version),
        name: v.name,
        description: v.description,
        reportsToRoleId: v.reportsToRoleId,
        ...(role.isSystemAdmin ? {} : { permissions: v.permissions }),
      })
      return respond.redirect(`${ctx.url('roles.show', { id })}?saved=1`)
    } catch (error) {
      return form(ctx, { role, values: v }, { failure: formFailure(error), canManage: true }, 422)
    }
  }

  async function complete(ctx: HttpRequestContext): Promise<HttpResponse> {
    const id = ctx.params.id!
    await ctx.commands.dispatch(CompleteBusinessRole, { id, version: Number(ctx.body.version) })
    return respond.redirect(`${ctx.url('roles.show', { id })}?saved=1`)
  }

  return { index, addTemplates, create, store, show, update, complete }
}
