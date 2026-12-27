/** Kurulum · Cari grupları (Modül Kitapçığı contacts, "Ekranlar ve menü"). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreatePartnerGroup,
  ListPartnerGroups,
  UpdatePartnerGroup,
  type PartnerGroupDto,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const SETTINGS = 'contacts.settings.manage'

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [groups, canManage] = await Promise.all([ctx.queries.ask(ListPartnerGroups, {}), ctx.can(SETTINGS)])
  const name = new Map(groups.map((g) => [g.id, g.name]))
  return respond.view('contacts::groups/index', {
    groups: groups.map((g) => ({ ...g, parentName: g.parentId ? (name.get(g.parentId) ?? '') : '' })),
    canManage,
    links: { create: ctx.url('partner-groups.new'), show: (id: string) => ctx.url('partner-groups.show', { id }) },
  })
}

async function form(
  ctx: HttpRequestContext,
  data: { group?: PartnerGroupDto; values: Record<string, unknown> },
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [groups, canManage] = await Promise.all([ctx.queries.ask(ListPartnerGroups, {}), ctx.can(SETTINGS)])
  return respond.view(
    'contacts::groups/form',
    {
      ...data,
      ...extra,
      canManage,
      parentOptions: groups
        .filter((g) => g.id !== data.group?.id)
        .map((g) => ({ value: g.id, label: g.name, sublabel: g.code })),
      links: {
        index: ctx.url('partner-groups.index'),
        action: data.group ? ctx.url('partner-groups.update', { id: data.group.id }) : ctx.url('partner-groups.store'),
      },
    },
    status
  )
}

const values = (ctx: HttpRequestContext) => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  parentId: str(ctx.body.parentId),
})

export const create = (ctx: HttpRequestContext) => form(ctx, { values: {} }, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = values(ctx)
  try {
    await ctx.commands.dispatch(CreatePartnerGroup, {
      code: v.code,
      name: v.name,
      ...(v.parentId ? { parentId: v.parentId } : {}),
    })
    return respond.redirect(`${ctx.url('partner-groups.index')}?saved=1`)
  } catch (error) {
    return form(ctx, { values: v }, { failure: formFailure(error) }, 422)
  }
}

async function findGroup(ctx: HttpRequestContext) {
  return (await ctx.queries.ask(ListPartnerGroups, {})).find((g) => g.id === ctx.params.id)
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const group = await findGroup(ctx)
  if (!group) return respond.redirect(ctx.url('partner-groups.index'))
  return form(
    ctx,
    { group, values: { ...group, parentId: group.parentId ?? '' } },
    ctx.query.saved === '1' ? { saved: __('Grup kaydedildi.') } : {}
  )
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = values(ctx)
  try {
    await ctx.commands.dispatch(UpdatePartnerGroup, {
      id: ctx.params.id!,
      version: Number(ctx.body.version),
      code: v.code,
      name: v.name,
      ...(v.parentId ? { parentId: v.parentId } : {}),
    })
    return respond.redirect(`${ctx.url('partner-groups.show', { id: ctx.params.id! })}?saved=1`)
  } catch (error) {
    const group = await findGroup(ctx)
    if (!group) return respond.redirect(ctx.url('partner-groups.index'))
    return form(ctx, { group, values: v }, { failure: formFailure(error) }, 422)
  }
}
