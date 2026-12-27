/** Kurulum · Vergi grupları (Modül Kitapçığı product, "Vergi"): ürünün satış ve alış vergileri. */
import { __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateTaxGroup,
  ListProductTaxes,
  ListTaxGroups,
  UpdateTaxGroup,
  type OtvListDto,
  type TaxGroupDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, list, str, type FormFailure } from '../form-errors.ts'

const SETTINGS = 'product.settings.manage'
export const OTV_LABELS: Record<OtvListDto, string> = translated({
  '': 'ÖTV yok',
  'I': '(I) sayılı liste · akaryakıt',
  'II': '(II) sayılı liste · taşıtlar',
  'III': '(III) sayılı liste · tütün, alkol',
  'IV': '(IV) sayılı liste · dayanıklı tüketim',
})

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [groups, taxes, canManage] = await Promise.all([
    ctx.queries.ask(ListTaxGroups, { includeInactive: true }),
    ctx.queries.ask(ListProductTaxes, {}),
    ctx.can(SETTINGS),
  ])
  const taxName = new Map(taxes.map((t) => [t.id, t.name]))
  const names = (ids: readonly string[]) => ids.map((id) => taxName.get(id) ?? '?').join(', ') || '–'
  return respond.view('product::tax-groups/index', {
    groups: groups.map((g) => ({ ...g, sale: names(g.saleTaxIds), purchase: names(g.purchaseTaxIds) })),
    otvLabels: OTV_LABELS,
    canManage,
    saved: ctx.query.saved === '1' ? __('Vergi grubu kaydedildi.') : '',
    links: { create: ctx.url('tax-groups.new'), show: (id: string) => ctx.url('tax-groups.show', { id }) },
  })
}

type Values = Record<string, unknown>

async function form(
  ctx: HttpRequestContext,
  data: { group?: TaxGroupDto; values: Values },
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [taxes, canManage] = await Promise.all([ctx.queries.ask(ListProductTaxes, {}), ctx.can(SETTINGS)])
  const option = (t: (typeof taxes)[number]) => ({ value: t.id, label: t.name, sublabel: t.rateText })
  const group = data.group
  return respond.view(
    'product::tax-groups/form',
    {
      ...data,
      ...extra,
      canManage,
      saleTaxes: taxes.filter((t) => t.scope !== 'purchase').map(option),
      purchaseTaxes: taxes.filter((t) => t.scope !== 'sale').map(option),
      otvOptions: Object.entries(OTV_LABELS).map(([value, label]) => ({ value, label })),
      links: {
        index: ctx.url('tax-groups.index'),
        action: group ? ctx.url('tax-groups.update', { id: group.id }) : ctx.url('tax-groups.store'),
        products: ctx.url('products.index'),
      },
    },
    status
  )
}

const values = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  saleTaxIds: list(ctx.body.saleTaxIds),
  purchaseTaxIds: list(ctx.body.purchaseTaxIds),
  otvList: str(ctx.body.otvList),
  withholdingCode: str(ctx.body.withholdingCode),
  isActive: flag(ctx.body.isActive),
})

const input = (v: Values) => ({
  code: v.code as string,
  name: v.name as string,
  saleTaxIds: v.saleTaxIds as string[],
  purchaseTaxIds: v.purchaseTaxIds as string[],
  otvList: v.otvList as OtvListDto,
  ...(v.withholdingCode ? { withholdingCode: v.withholdingCode as string } : {}),
  isActive: v.isActive === true,
})

export const create = (ctx: HttpRequestContext) => form(ctx, { values: { isActive: true, otvList: '' } }, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = values(ctx)
  try {
    const group = await ctx.commands.dispatch(CreateTaxGroup, input(v))
    return respond.redirect(`${ctx.url('tax-groups.show', { id: group.id })}?saved=1`)
  } catch (error) {
    return form(ctx, { values: v }, { failure: formFailure(error) }, 422)
  }
}

const find = async (ctx: HttpRequestContext) =>
  (await ctx.queries.ask(ListTaxGroups, { includeInactive: true })).find((g) => g.id === ctx.params.id)

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const group = await find(ctx)
  if (!group) return respond.redirect(ctx.url('tax-groups.index'))
  return form(ctx, { group, values: { ...group } }, ctx.query.saved === '1' ? { saved: __('Vergi grubu kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = values(ctx)
  try {
    await ctx.commands.dispatch(UpdateTaxGroup, { ...input(v), id: ctx.params.id!, version: Number(ctx.body.version) })
    return respond.redirect(`${ctx.url('tax-groups.show', { id: ctx.params.id! })}?saved=1`)
  } catch (error) {
    const group = await find(ctx)
    if (!group) return respond.redirect(ctx.url('tax-groups.index'))
    return form(ctx, { group, values: v }, { failure: formFailure(error) }, 422)
  }
}
