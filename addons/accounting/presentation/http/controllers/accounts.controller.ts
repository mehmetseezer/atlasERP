/** Genel muhasebe · Kurulum · Hesap planı. */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateAccount,
  DeleteAccount,
  GetAccount,
  GetEntryLookups,
  ListAccounts,
  UpdateAccount,
  type AccountDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { ACCOUNT_TYPE } from '../labels.ts'

type Values = { code: string; name: string; currencyCode: string; requiresPartner: boolean; requiresCostCenter: boolean; isActive: boolean }
type Extra = { failure?: FormFailure; saved?: string }

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [accounts, canManage] = await Promise.all([
    ctx.queries.ask(ListAccounts, { includeInactive: true }),
    ctx.can('accounting.account.manage'),
  ])
  return respond.view('accounting::accounts/index', {
    canManage: canManage && accounts.length > 0,
    saved: ctx.query.deleted === '1' ? __('Hesap silindi.') : undefined,
    rows: accounts.map((a) => ({
      code: a.code,
      name: a.name,
      level: a.level,
      type: ACCOUNT_TYPE[a.type],
      balance: a.normalBalance === 'debit' ? __('Borç') : __('Alacak'),
      postable: a.isPostable,
      partner: a.requiresPartner,
      currency: a.currencyCode ?? '',
      isActive: a.isActive,
      href: ctx.url('accounts.show', { id: a.id }),
    })),
    links: { create: ctx.url('accounts.new'), periods: ctx.url('periods.index') },
  })
}

async function form(
  ctx: HttpRequestContext,
  doc: (AccountDto & { hasEntries: boolean }) | undefined,
  values: Values,
  extra: Extra,
  status?: number
): Promise<HttpResponse> {
  const [canManage, canLookup] = await Promise.all([
    ctx.can('accounting.account.manage'),
    ctx.can('accounting.entry.create'),
  ])
  const currencies = canLookup ? (await ctx.queries.ask(GetEntryLookups, {})).currencies : []
  // Seçili döviz listede yoksa (izin ya da pasif para birimi) yine görünsün.
  const codes = [...new Set([...currencies, ...(values.currencyCode ? [values.currencyCode] : [])])]
  return respond.view(
    'accounting::accounts/form',
    {
      doc: doc ?? null,
      values,
      locked: !canManage,
      ...extra,
      text: doc
        ? { type: ACCOUNT_TYPE[doc.type], balance: doc.normalBalance === 'debit' ? __('Borç') : __('Alacak') }
        : null,
      canDelete: canManage && !!doc && !doc.isSystem && !doc.hasEntries,
      canAddChild: canManage && !!doc && !doc.hasEntries,
      currencies: codes.map((c) => ({ value: c, label: c })),
      links: {
        index: ctx.url('accounts.index'),
        action: doc ? ctx.url('accounts.update', { id: doc.id }) : ctx.url('accounts.store'),
        remove: doc ? ctx.url('accounts.destroy', { id: doc.id }) : '',
        child: doc ? `${ctx.url('accounts.new')}?parent=${doc.code}` : '',
      },
    },
    status
  )
}

const valuesOf = (a: AccountDto): Values => ({
  code: a.code,
  name: a.name,
  currencyCode: a.currencyCode ?? '',
  requiresPartner: a.requiresPartner,
  requiresCostCenter: a.requiresCostCenter,
  isActive: a.isActive,
})
const load = (ctx: HttpRequestContext) => ctx.queries.ask(GetAccount, { id: ctx.params.id! })

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const parentCode = str(ctx.query.parent)
  const parent = parentCode
    ? (await ctx.queries.ask(ListAccounts, {})).find((a) => a.code === parentCode)
    : undefined
  return form(
    ctx,
    undefined,
    {
      code: parent ? (parent.level < 3 ? parent.code : `${parent.code}.`) : '',
      name: '',
      currencyCode: parent?.currencyCode ?? '',
      requiresPartner: parent?.requiresPartner ?? false,
      requiresCostCenter: parent?.requiresCostCenter ?? false,
      isActive: true,
    },
    {}
  )
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await load(ctx)
  return form(ctx, doc, valuesOf(doc), ctx.query.saved === '1' ? { saved: __('Hesap kaydedildi.') } : {})
}

async function save(ctx: HttpRequestContext, id?: string): Promise<HttpResponse> {
  const values: Values = {
    code: str(ctx.body.code).trim(),
    name: str(ctx.body.name),
    currencyCode: str(ctx.body.currencyCode),
    requiresPartner: flag(ctx.body.requiresPartner),
    requiresCostCenter: flag(ctx.body.requiresCostCenter),
    isActive: flag(ctx.body.isActive),
  }
  const { code, ...input } = values
  try {
    const saved = id
      ? await ctx.commands.dispatch(UpdateAccount, { ...input, id, version: Number(ctx.body.version) })
      : await ctx.commands.dispatch(CreateAccount, { ...input, code })
    return respond.redirect(`${ctx.url('accounts.show', { id: saved.id })}?saved=1`)
  } catch (error) {
    const failure = formFailure(error)
    const doc = id ? await load(ctx) : undefined
    return form(ctx, doc, doc ? { ...values, code: doc.code } : values, { failure }, 422)
  }
}
export const store = (ctx: HttpRequestContext) => save(ctx)
export const update = (ctx: HttpRequestContext) => save(ctx, ctx.params.id!)

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteAccount, { id: ctx.params.id! })
    return respond.redirect(`${ctx.url('accounts.index')}?deleted=1`)
  } catch (error) {
    const failure = formFailure(error)
    const doc = await load(ctx)
    return form(ctx, doc, valuesOf(doc), { failure }, 422)
  }
}
