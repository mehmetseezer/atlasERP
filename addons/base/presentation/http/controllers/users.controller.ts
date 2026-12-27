import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateUser,
  GetUser,
  ListCompanies,
  ListRoles,
  ListUsers,
  SetUserPassword,
  SetUserRoles,
  UpdateUser,
  type RoleDto,
} from '../../../contracts/index.ts'
import { formFailure, list, str, type FormFailure } from '../form-errors.ts'

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const showInactive = ctx.query.inactive === '1'
  const users = await ctx.queries.ask(ListUsers, {
    includeInactive: showInactive,
  })
  return respond.view('base::users/index', {
    users,
    showInactive,
    canManage: await ctx.can('base.user.manage'),
    links: {
      create: ctx.url('users.new'),
      index: ctx.url('users.index'),
      show: (id: string) => ctx.url('users.show', { id }),
    },
  })
}

async function roleOptions(ctx: HttpRequestContext): Promise<RoleDto[]> {
  return (await ctx.can('base.role.read')) ? ctx.queries.ask(ListRoles, {}) : []
}

function newForm(
  ctx: HttpRequestContext,
  roles: RoleDto[],
  form: Record<string, unknown>,
  failure?: FormFailure,
  status?: number
) {
  return respond.view(
    'base::users/new',
    {
      roles,
      form,
      failure,
      links: { index: ctx.url('users.index'), store: ctx.url('users.store') },
    },
    status
  )
}

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  return newForm(ctx, await roleOptions(ctx), {
    name: '',
    email: '',
    phone: '',
    roleIds: [],
  })
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const form = {
    name: str(ctx.body.name),
    email: str(ctx.body.email),
    phone: str(ctx.body.phone),
    roleIds: list(ctx.body.roleIds),
  }
  const password = str(ctx.body.password)
  try {
    const user = await ctx.commands.dispatch(CreateUser, {
      name: form.name,
      email: form.email,
      ...(form.phone ? { phone: form.phone } : {}),
      ...(password ? { password } : {}),
      ...(form.roleIds.length ? { roleIds: form.roleIds } : {}),
    })
    return respond.redirect(`${ctx.url('users.show', { id: user.id })}?saved=1`)
  } catch (error) {
    return newForm(ctx, await roleOptions(ctx), form, formFailure(error), 422)
  }
}

async function detail(
  ctx: HttpRequestContext,
  extra: {
    failure?: FormFailure
    passwordFailure?: FormFailure
    saved?: string
  } = {},
  status?: number
) {
  const id = ctx.params.id!
  const user = await ctx.queries.ask(GetUser, { id })
  const roles = await roleOptions(ctx)
  const companyRoleIds = new Set(user.access.flatMap((a) => a.roleIds))
  // Bilgi kutusu: kullanıcının üye olduğu şirketler (şirket listesini görme izni yoksa yalnızca sayı).
  const companies = await ctx.queries.ask(ListCompanies, { includeInactive: true }).catch(() => [])
  const companyNames = new Map(companies.map((c) => [c.id, c.tradeName || c.legalName]))
  const access = user.access.map((a) => ({
    name: companyNames.get(a.companyId) ?? __('Şirket'),
    isDefault: a.isDefault,
    roleCount: a.roleIds.length,
  }))
  return respond.view(
    'base::users/show',
    {
      user,
      access,
      roles: roles.map((r) => ({ ...r, checked: companyRoleIds.has(r.id) })),
      canManage: await ctx.can('base.user.manage'),
      saved: extra.saved ?? (ctx.query.saved === '1' ? __('Değişiklikler kaydedildi.') : undefined),
      failure: extra.failure,
      passwordFailure: extra.passwordFailure,
      links: {
        index: ctx.url('users.index'),
        update: ctx.url('users.update', { id }),
        password: ctx.url('users.password', { id }),
        ...((await ctx.can('base.access.manage')) && access.length ? { access: ctx.url('access.show', { id }) } : {}),
      },
    },
    status
  )
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  return detail(ctx)
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    await ctx.commands.dispatch(UpdateUser, {
      id,
      version: Number(ctx.body.version),
      name: str(ctx.body.name),
      phone: str(ctx.body.phone),
      isActive: ctx.body.isActive === 'true' || ctx.body.isActive === 'on',
    })
    if (ctx.body.rolesSubmitted === '1')
      await ctx.commands.dispatch(SetUserRoles, {
        userId: id,
        roleIds: list(ctx.body.roleIds),
      })
    return respond.redirect(`${ctx.url('users.show', { id })}?saved=1`)
  } catch (error) {
    return detail(ctx, { failure: formFailure(error) }, 422)
  }
}

export async function password(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    await ctx.commands.dispatch(SetUserPassword, {
      id,
      password: str(ctx.body.password),
      mustChange: ctx.body.mustChange === 'on',
    })
    return detail(ctx, {
      saved: __('Parola güncellendi; kullanıcının açık oturumları kapatıldı.'),
    })
  } catch (error) {
    return detail(ctx, { passwordFailure: formFailure(error) }, 422)
  }
}
