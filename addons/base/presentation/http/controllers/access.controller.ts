/** Yetki yönetimi ekranları (ADR-0036): kullanıcı × modül özeti ve bir kullanıcının modül yetkileri. */
import { __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetUserAccess,
  ListUserAccess,
  SetAccessDelegation,
  SetUserAccess,
  type AccessDetailDto,
  type AccessLevelDto,
} from '../../../contracts/index.ts'
import { formFailure, list, str, type FormFailure } from '../form-errors.ts'

export const LEVELS: Record<AccessLevelDto, { text: string; variant: string }> = translated({
  none: { text: 'Erişim yok', variant: 'neutral' },
  read: { text: 'Görüntüleme', variant: 'info' },
  partial: { text: 'Kısmi', variant: 'warning' },
  full: { text: 'Tam yetki', variant: 'success' },
})

const EVERY = '*'

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const users = await ctx.queries.ask(ListUserAccess, {})
  const modules = users[0]?.modules.map(({ id, name }) => ({ id, name })) ?? []
  const module = modules.find((m) => m.id === ctx.query.module)
  const names = new Map(modules.map((m) => [m.id, m.name]))
  const label = (ids: readonly string[]) =>
    ids.includes(EVERY) ? __('Tüm modüller') : ids.map((id) => names.get(id) ?? id).join(', ')
  return respond.view('base::access/index', {
    module,
    levels: LEVELS,
    users: users.map((u) => {
      const open = u.modules.filter((m) => m.level !== 'none')
      return {
        ...u,
        level: module ? u.modules.find((m) => m.id === module.id)!.level : undefined,
        open: open.length,
        openNames: open.map((m) => m.name).join(', '),
        delegatedText: label(u.delegated),
        href: `${ctx.url('access.show', { id: u.userId })}${module ? `?module=${module.id}` : ''}`,
      }
    }),
    total: modules.length,
    views: [
      { label: __('Tüm modüller'), href: ctx.url('access.index'), active: !module },
      ...modules.map((m) => ({ label: m.name, href: `${ctx.url('access.index')}?module=${m.id}`, active: m.id === module?.id })),
    ],
    links: { index: ctx.url('access.index') },
  })
}

/** Aynı kaydın izinleri (görüntüle, ekle, düzenle…) bir kutuda toplanır. */
function resources(permissions: AccessDetailDto['modules'][number]['permissions'], granted: (name: string, now: boolean) => boolean) {
  const byResource = new Map<string, Array<(typeof permissions)[number]>>()
  for (const p of permissions) {
    const shown = { ...p, granted: granted(p.name, p.granted) }
    byResource.set(p.resource, [...(byResource.get(p.resource) ?? []), shown])
  }
  return [...byResource.values()]
}

async function detail(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; submitted?: ReadonlySet<string> } = {},
  status?: number
): Promise<HttpResponse> {
  const id = ctx.params.id!
  const access = await ctx.queries.ask(GetUserAccess, { userId: id })
  const { submitted } = extra
  const modules = access.modules.map((m) => ({
    ...m,
    open: m.id === ctx.query.module,
    granted: m.permissions.filter((p) => p.granted).length,
    resources: resources(m.permissions, (name, now) => (submitted && m.editable ? submitted.has(name) : now)),
  }))
  return respond.view(
    'base::access/show',
    {
      access,
      modules,
      editable: modules.some((m) => m.editable),
      levels: LEVELS,
      overrides: modules.reduce((n, m) => n + m.permissions.filter((p) => p.granted !== p.fromRole).length, 0),
      openCount: modules.filter((m) => m.granted > 0).length,
      every: access.delegated.includes(EVERY),
      saved: ctx.query.saved === '1' ? __('Yetkiler kaydedildi; kullanıcının bir sonraki isteğinde geçerli olur.') : undefined,
      failure: extra.failure,
      links: {
        index: ctx.url('access.index'),
        update: ctx.url('access.update', { id }),
        delegation: ctx.url('access.delegation', { id }),
        ...((await ctx.can('base.user.read')) ? { user: ctx.url('users.show', { id }) } : {}),
      },
    },
    status
  )
}

export const show = (ctx: HttpRequestContext): Promise<HttpResponse> => detail(ctx)

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const permissions = list(ctx.body.permissions)
  try {
    await ctx.commands.dispatch(SetUserAccess, {
      userId: id,
      fingerprint: str(ctx.body.fingerprint),
      modules: list(ctx.body.modules),
      permissions,
    })
    return respond.redirect(`${ctx.url('access.show', { id })}?saved=1`)
  } catch (error) {
    return detail(ctx, { failure: formFailure(error), submitted: new Set(permissions) }, 422)
  }
}

export async function delegation(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    await ctx.commands.dispatch(SetAccessDelegation, { userId: id, modules: list(ctx.body.modules) })
    return respond.redirect(`${ctx.url('access.show', { id })}?saved=1`)
  } catch (error) {
    return detail(ctx, { failure: formFailure(error) }, 422)
  }
}
