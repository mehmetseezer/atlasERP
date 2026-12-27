/** Genel muhasebe · Kurulum · Masraf merkezleri. */
import { NotFoundError, __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateCostCenter,
  DeleteCostCenter,
  ListCostCenters,
  UpdateCostCenter,
  type CostCenterDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { COST_CENTER_TYPE, toOptions } from '../labels.ts'

type Values = { code: string; name: string; type: string; parentId: string; isActive: boolean }
type Extra = { failure?: FormFailure; saved?: string }

/** Ağaç sırası: her merkezin ardından altındakiler */
function tree(all: readonly CostCenterDto[], parentId: string | null = null, depth = 0): Array<CostCenterDto & { depth: number }> {
  return all
    .filter((c) => c.parentId === parentId)
    .flatMap((c) => [{ ...c, depth }, ...tree(all, c.id, depth + 1)])
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, canManage] = await Promise.all([
    ctx.queries.ask(ListCostCenters, {}),
    ctx.can('accounting.account.manage'),
  ])
  return respond.view('accounting::cost-centers/index', {
    canManage,
    saved: ctx.query.deleted === '1' ? __('Masraf merkezi silindi.') : undefined,
    rows: tree(all).map((c) => ({
      code: c.code,
      name: c.name,
      indent: 12 + c.depth * 16,
      type: COST_CENTER_TYPE[c.type],
      isActive: c.isActive,
      href: ctx.url('cost-centers.show', { id: c.id }),
    })),
    links: { create: ctx.url('cost-centers.new') },
  })
}

async function form(
  ctx: HttpRequestContext,
  doc: CostCenterDto | undefined,
  values: Values,
  extra: Extra,
  status?: number
): Promise<HttpResponse> {
  const [all, canManage] = await Promise.all([
    ctx.queries.ask(ListCostCenters, {}),
    ctx.can('accounting.account.manage'),
  ])
  return respond.view(
    'accounting::cost-centers/form',
    {
      doc: doc ?? null,
      values,
      locked: !canManage,
      ...extra,
      types: toOptions(COST_CENTER_TYPE),
      parents: tree(all)
        .filter((c) => c.id !== doc?.id && (c.isActive || c.id === values.parentId))
        .map((c) => ({ value: c.id, label: `${c.code} ${c.name}` })),
      links: {
        index: ctx.url('cost-centers.index'),
        action: doc ? ctx.url('cost-centers.update', { id: doc.id }) : ctx.url('cost-centers.store'),
        remove: doc ? ctx.url('cost-centers.destroy', { id: doc.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (c: CostCenterDto): Values => ({
  code: c.code,
  name: c.name,
  type: c.type,
  parentId: c.parentId ?? '',
  isActive: c.isActive,
})
async function load(ctx: HttpRequestContext): Promise<CostCenterDto> {
  const doc = (await ctx.queries.ask(ListCostCenters, {})).find((c) => c.id === ctx.params.id)
  if (!doc) throw new NotFoundError(__('Masraf merkezi bulunamadı.'))
  return doc
}

export const create = (ctx: HttpRequestContext) =>
  form(ctx, undefined, { code: '', name: '', type: 'admin', parentId: '', isActive: true }, {})
export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  return form(ctx, doc, valuesOf(doc), ctx.query.saved === '1' ? { saved: __('Masraf merkezi kaydedildi.') } : {})
}

async function save(ctx: HttpRequestContext, id?: string): Promise<HttpResponse> {
  const values: Values = {
    code: str(ctx.body.code).trim(),
    name: str(ctx.body.name),
    type: str(ctx.body.type),
    parentId: str(ctx.body.parentId),
    isActive: flag(ctx.body.isActive),
  }
  const input = { ...values, type: values.type as 'admin' }
  try {
    const saved = id
      ? await ctx.commands.dispatch(UpdateCostCenter, { ...input, id, version: Number(ctx.body.version) })
      : await ctx.commands.dispatch(CreateCostCenter, input)
    return respond.redirect(`${ctx.url('cost-centers.show', { id: saved.id })}?saved=1`)
  } catch (error) {
    const failure = formFailure(error)
    return form(ctx, id ? await load(ctx) : undefined, values, { failure }, 422)
  }
}
export const store = (ctx: HttpRequestContext) => save(ctx)
export const update = (ctx: HttpRequestContext) => save(ctx, ctx.params.id!)

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteCostCenter, { id: ctx.params.id! })
    return respond.redirect(`${ctx.url('cost-centers.index')}?deleted=1`)
  } catch (error) {
    const failure = formFailure(error)
    const doc = await load(ctx)
    return form(ctx, doc, valuesOf(doc), { failure }, 422)
  }
}
