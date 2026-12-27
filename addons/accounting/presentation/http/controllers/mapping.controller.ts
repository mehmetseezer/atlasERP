/** Genel muhasebe · Kurulum · Hesap belirleme kuralları. */
import { NotFoundError, __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateMappingRule,
  DeleteMappingRule,
  GetMappingLookups,
  ListMappingRules,
  LoadDefaultMappingRules,
  UpdateMappingRule,
  type MappingLookupsDto,
  type MappingRuleDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { COST_SET, EVENT_TYPE } from '../labels.ts'

const KEYS = [
  'accountRole',
  'eventType',
  'accountCode',
  'partnerGroupId',
  'productCategoryId',
  'taxId',
  'currencyCode',
  'costCenterId',
  'priority',
] as const
type Values = Record<(typeof KEYS)[number], string> & { isActive: boolean }
type Extra = { failure?: FormFailure; saved?: string }

/** "Cari grubu: Bayiler · USD"; adı görülemeyen kayıt için genel ifade */
function conditionText(r: MappingRuleDto, l: MappingLookupsDto): string {
  const name = (items: ReadonlyArray<{ id: string; name: string }>, id: string | null, label: string) =>
    id ? [`${label}: ${items.find((x) => x.id === id)?.name ?? __('seçili kayıt')}`] : []
  return [
    ...name(l.partnerGroups, r.partnerGroupId, __('Cari grubu')),
    ...name(l.categories, r.productCategoryId, __('Kategori')),
    ...name(l.taxes, r.taxId, __('Vergi')),
    ...(r.currencyCode ? [r.currencyCode] : []),
    ...name(l.costCenters, r.costCenterId, __('Masraf merkezi')),
    ...(r.eventType ? [EVENT_TYPE[r.eventType] ?? r.eventType] : []),
  ].join(' · ')
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rules, lookups] = await Promise.all([
    ctx.queries.ask(ListMappingRules, {}),
    ctx.queries.ask(GetMappingLookups, {}),
  ])
  const added = str(ctx.query.added)
  const saved =
    ctx.query.deleted === '1'
      ? __('Kural silindi.')
      : /^\d+$/.test(added)
        ? Number(added)
          ? __('{added} varsayılan kural eklendi.', { added })
          : __('Eksik varsayılan kural yok.')
        : undefined
  return respond.view('accounting::mapping/index', {
    saved,
    started: lookups.accounts.length > 0,
    missing: lookups.roles.filter((r) => !r.covered).map((r) => r.label),
    rows: rules.map((r) => ({
      role: r.roleLabel,
      condition: conditionText(r, lookups) || __('Koşulsuz'),
      account: r.accountCode,
      name: r.accountName,
      costSet: COST_SET[r.costSet] ?? '',
      priority: r.priority,
      isActive: r.isActive,
      problem: r.accountProblem,
      href: ctx.url('mapping.show', { id: r.id }),
    })),
    links: {
      create: ctx.url('mapping.new'),
      defaults: ctx.url('mapping.defaults'),
      periods: ctx.url('periods.index'),
    },
  })
}

async function form(
  ctx: HttpRequestContext,
  doc: MappingRuleDto | undefined,
  values: Values,
  extra: Extra,
  status?: number
): Promise<HttpResponse> {
  const lookups = await ctx.queries.ask(GetMappingLookups, {})
  const named = (items: ReadonlyArray<{ id: string; name: string }>, selected: string) => [
    ...items.map((x) => ({ value: x.id, label: x.name })),
    // Seçili kayıt listede yoksa (izin ya da pasif) kaydederken düşmesin.
    ...(selected && !items.some((x) => x.id === selected) ? [{ value: selected, label: __('Seçili kayıt') }] : []),
  ]
  const accounts = lookups.accounts.map((a) => ({ value: a.code, label: `${a.code} ${a.name}` }))
  if (doc && !accounts.some((a) => a.value === doc.accountCode))
    accounts.unshift({ value: doc.accountCode, label: `${doc.accountCode} ${doc.accountName}` })
  return respond.view(
    'accounting::mapping/form',
    {
      doc: doc ?? null,
      values,
      ...extra,
      options: {
        roles: lookups.roles.map((r) => ({ value: r.role, label: r.label })),
        events: [...new Set(lookups.roles.flatMap((r) => r.events))].map((e) => ({
          value: e,
          label: EVENT_TYPE[e] ?? e,
        })),
        accounts,
        partnerGroups: named(lookups.partnerGroups, values.partnerGroupId),
        categories: named(lookups.categories, values.productCategoryId),
        taxes: named(lookups.taxes, values.taxId),
        currencies: lookups.currencies.map((c) => ({ value: c, label: c })),
        costCenters: named(lookups.costCenters, values.costCenterId),
      },
      links: {
        index: ctx.url('mapping.index'),
        action: doc ? ctx.url('mapping.update', { id: doc.id }) : ctx.url('mapping.store'),
        remove: doc ? ctx.url('mapping.destroy', { id: doc.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (r: MappingRuleDto): Values => ({
  accountRole: r.accountRole,
  eventType: r.eventType,
  accountCode: r.accountCode,
  partnerGroupId: r.partnerGroupId ?? '',
  productCategoryId: r.productCategoryId ?? '',
  taxId: r.taxId ?? '',
  currencyCode: r.currencyCode ?? '',
  costCenterId: r.costCenterId ?? '',
  priority: String(r.priority),
  isActive: r.isActive,
})

async function load(ctx: HttpRequestContext): Promise<MappingRuleDto> {
  const rule = (await ctx.queries.ask(ListMappingRules, {})).find((r) => r.id === ctx.params.id)
  if (!rule) throw new NotFoundError(__('Hesap belirleme kuralı bulunamadı.'))
  return rule
}

export const create = (ctx: HttpRequestContext) =>
  form(
    ctx,
    undefined,
    { ...(Object.fromEntries(KEYS.map((k) => [k, ''])) as Omit<Values, 'isActive'>), priority: '0', isActive: true },
    {}
  )

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  const saved = ctx.query.saved === '1' ? { saved: __('Kural kaydedildi. Eşlenemeyen olayları yeniden işleyebilirsiniz.') } : {}
  return form(ctx, doc, valuesOf(doc), saved)
}

async function save(ctx: HttpRequestContext, id?: string): Promise<HttpResponse> {
  const values: Values = {
    ...(Object.fromEntries(KEYS.map((k) => [k, str(ctx.body[k]).trim()])) as Omit<Values, 'isActive'>),
    isActive: flag(ctx.body.isActive),
  }
  const input = { ...values, priority: values.priority as unknown as number }
  try {
    const saved = id
      ? await ctx.commands.dispatch(UpdateMappingRule, { ...input, id, version: Number(ctx.body.version) })
      : await ctx.commands.dispatch(CreateMappingRule, input)
    return respond.redirect(`${ctx.url('mapping.show', { id: saved.id })}?saved=1`)
  } catch (error) {
    const failure = formFailure(error)
    return form(ctx, id ? await load(ctx) : undefined, values, { failure }, 422)
  }
}
export const store = (ctx: HttpRequestContext) => save(ctx)
export const update = (ctx: HttpRequestContext) => save(ctx, ctx.params.id!)

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(DeleteMappingRule, { id: ctx.params.id! })
  return respond.redirect(`${ctx.url('mapping.index')}?deleted=1`)
}

export async function defaults(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { added } = await ctx.commands.dispatch(LoadDefaultMappingRules, {})
  return respond.redirect(`${ctx.url('mapping.index')}?added=${added}`)
}
