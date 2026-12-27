/** Sistem yönetimi · Onay · Vekâletler (iş kuralı 9): kendi vekâletleri; yönetici hepsini görür. */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateDelegation,
  ListColleagues,
  ListDelegations,
  RevokeDelegation,
  type DelegationDto,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const MANAGE = 'base.delegation.manage'
const dmy = (iso: string) => iso.split('-').reverse().join('.')

interface Values {
  userId: string
  delegateId: string
  validFrom: string
  validTo: string
  documentTypes: string
  reason: string
}

async function page(
  ctx: HttpRequestContext,
  extra: { values?: Partial<Values>; failure?: FormFailure; saved?: string } = {},
  status?: number
): Promise<HttpResponse> {
  const canManage = await ctx.can(MANAGE)
  const [rows, colleagues] = await Promise.all([
    ctx.queries.ask(ListDelegations, { scope: canManage ? 'all' : 'mine' }),
    ctx.queries.ask(ListColleagues, {}),
  ])
  const today = localDate(new Date())
  const options = colleagues.map((c) => ({ value: c.id, label: c.name }))
  return respond.view(
    'base::delegations/index',
    {
      canManage,
      rows: rows.map((d: DelegationDto) => ({
        ...d,
        period: `${dmy(d.validFrom)} – ${dmy(d.validTo)}`,
        types: d.documentTypes.length ? d.documentTypes.join(', ') : __('Bütün belgeler'),
        badge: d.active
          ? { text: __('Geçerli'), variant: 'success' }
          : d.validTo < today
            ? { text: __('Süresi doldu'), variant: 'neutral' }
            : { text: __('Başlamadı'), variant: 'info' },
        revoke: ctx.url('delegations.revoke', { id: d.id }),
      })),
      userOptions: options,
      delegateOptions: options,
      values: { validFrom: today, validTo: today, ...extra.values },
      ...(extra.failure ? { failure: extra.failure } : {}),
      ...(extra.saved ? { saved: extra.saved } : {}),
      links: { store: ctx.url('delegations.store') },
    },
    status
  )
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const saved =
    ctx.query.saved === '1' ? __('Vekâlet kaydedildi.') : ctx.query.saved === 'revoked' ? __('Vekâlet kaldırıldı.') : ''
  return page(ctx, saved ? { saved } : {})
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v: Values = {
    userId: str(ctx.body.userId),
    delegateId: str(ctx.body.delegateId),
    validFrom: str(ctx.body.validFrom),
    validTo: str(ctx.body.validTo),
    documentTypes: str(ctx.body.documentTypes),
    reason: str(ctx.body.reason),
  }
  try {
    await ctx.commands.dispatch(CreateDelegation, {
      ...(v.userId ? { userId: v.userId } : {}),
      delegateId: v.delegateId,
      validFrom: v.validFrom,
      validTo: v.validTo,
      documentTypes: v.documentTypes
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      ...(v.reason ? { reason: v.reason } : {}),
    })
    return respond.redirect(`${ctx.url('delegations.index')}?saved=1`)
  } catch (error) {
    return page(ctx, { values: v, failure: formFailure(error) }, 422)
  }
}

export async function revoke(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(RevokeDelegation, { id: ctx.params.id! })
    return respond.redirect(`${ctx.url('delegations.index')}?saved=revoked`)
  } catch (error) {
    return page(ctx, { failure: formFailure(error) }, 422)
  }
}
