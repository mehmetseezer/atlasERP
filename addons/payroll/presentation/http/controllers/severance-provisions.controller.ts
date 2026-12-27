/** Bordro · Kıdem tazminatı karşılığı: liste, hesap, kesinleştirme ve geri alma. */
import { __, translated } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateSeveranceProvision,
  DeleteSeveranceProvision,
  GetSeveranceProvision,
  PageSeveranceProvisions,
  PostSeveranceProvision,
  ReverseSeveranceProvision,
  SeveranceProvisionPanel,
  UpdateSeveranceProvision,
  type SeveranceProvisionDetailDto,
} from '../../../contracts/index.ts'
import { dmy, formFailure, qty, str, trMoney, type FormFailure } from '../form-errors.ts'

const STATUS = translated({ draft: { text: 'Taslak', variant: 'info' }, posted: { text: 'Kesinleşti', variant: 'success' } } as const)
const FIELDS = translated([
  { value: 'number', label: 'Numara' },
  { value: 'month', label: 'Ay' },
])
const SAVED: Record<string, string> = translated({ created: 'Karşılık hesaplandı.', updated: 'Karşılık yeniden hesaplandı.', posted: 'Karşılık kesinleşti; farkı muhasebeye gönderildi.', reversed: 'Karşılık geri alındı.' })
type Values = Record<string, string>

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageSeveranceProvisions, { grid })
  return respond.view('payroll::severance-provisions/index', {
    ...pageGrid(grid, page, FIELDS, (d) => ({
      href: ctx.url('severance-provisions.show', { id: d.id }),
      number: d.number,
      month: d.month,
      amounts: [trMoney(d.previousTotal), trMoney(d.change), trMoney(d.total)],
      badge: STATUS[d.status],
    })),
    canManage: await ctx.can('payroll.severance-provision.manage'),
    links: { create: ctx.url('severance-provisions.new') },
  })
}

async function form(ctx: HttpRequestContext, doc: SeveranceProvisionDetailDto | undefined, attempt: { failure?: FormFailure; values?: Values } = {}): Promise<HttpResponse> {
  const [canManage, canPost] = await Promise.all([ctx.can('payroll.severance-provision.manage'), ctx.can('payroll.severance-provision.post')])
  const at = (name: string) => (doc ? ctx.url(`severance-provisions.${name}`, { id: doc.id }) : '')
  const saved = SAVED[str(ctx.query.saved)]
  return respond.view(
    'payroll::severance-provisions/form',
    {
      doc: doc ?? null,
      editable: canManage && doc?.status !== 'posted',
      canPost: canPost && doc?.status === 'draft',
      canReverse: canPost && doc?.status === 'posted',
      badge: doc ? STATUS[doc.status] : null,
      meta: doc
        ? [
            { icon: 'ti ti-coins', text: __('Karşılık {total} TL', { total: trMoney(doc.total) }) },
            { icon: 'ti ti-history', text: __('Önceki {previousTotal} TL', { previousTotal: trMoney(doc.previousTotal) }) },
            { icon: 'ti ti-trending-up', text: __('Fark {change} TL', { change: trMoney(doc.change) }) },
          ]
        : [],
      values: attempt.values ?? { month: doc?.month ?? '', leaverRate: qty(doc?.leaverRate ?? '0'), notes: doc?.notes ?? '' },
      lines: (doc?.lines ?? []).map((l) => ({
        texts: [l.employeeNo, l.employeeName, l.costCenter || __('Tanımsız'), dmy(l.hiredOn), __('{years} yıl {days} gün', { years: l.years, days: l.days })],
        amounts: [trMoney(l.wage), trMoney(l.liability), trMoney(l.provision)],
      })),
      changes: (doc?.changes ?? []).map((c) => ({ center: c.costCenter || __('Tanımsız'), change: trMoney(c.change) })),
      panels: doc ? await ctx.panels(SeveranceProvisionPanel, { provisionId: doc.id }) : [],
      ...(attempt.failure ? { failure: attempt.failure } : saved ? { saved } : {}),
      links: { index: ctx.url('severance-provisions.index'), action: doc ? at('update') : ctx.url('severance-provisions.store'), post: at('post'), reverse: at('reverse'), remove: at('destroy') },
    },
    attempt.failure ? 422 : 200
  )
}

const load = (ctx: HttpRequestContext) => ctx.queries.ask(GetSeveranceProvision, { id: ctx.params.id! })
const back = (ctx: HttpRequestContext, id: string, saved: string) => respond.redirect(`${ctx.url('severance-provisions.show', { id })}?saved=${saved}`)
const read = (ctx: HttpRequestContext): Values => Object.fromEntries(['month', 'leaverRate', 'notes'].map((n) => [n, str(ctx.body[n]).trim()]))
const optional = (v: Values) => ({ ...(v.leaverRate ? { leaverRate: v.leaverRate } : {}), ...(v.notes ? { notes: v.notes } : {}) })

export const create = (ctx: HttpRequestContext) => form(ctx, undefined)
export const show = async (ctx: HttpRequestContext) => form(ctx, await load(ctx))

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = read(ctx)
  try {
    return back(ctx, (await ctx.commands.dispatch(CreateSeveranceProvision, { month: values.month!, ...optional(values) })).id, 'created')
  } catch (error) {
    return form(ctx, undefined, { values, failure: formFailure(error) })
  }
}

/** Komutu çalıştırır; hata olursa kaydı girilenlerle yeniden gösterir. */
async function step(ctx: HttpRequestContext, saved: string, run: (doc: SeveranceProvisionDetailDto, version: number) => Promise<unknown>, values?: Values): Promise<HttpResponse> {
  const doc = await load(ctx)
  try {
    await run(doc, Number(ctx.body.version) || doc.version)
    return back(ctx, doc.id, saved)
  } catch (error) {
    return form(ctx, doc, { ...(values ? { values: { ...values, month: doc.month } } : {}), failure: formFailure(error) })
  }
}
export function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = read(ctx)
  return step(ctx, 'updated', ({ id }, version) => ctx.commands.dispatch(UpdateSeveranceProvision, { id, version, ...optional(values) }), values)
}
export const post = (ctx: HttpRequestContext) => step(ctx, 'posted', ({ id }, version) => ctx.commands.dispatch(PostSeveranceProvision, { id, version }))
export const reverse = (ctx: HttpRequestContext) => step(ctx, 'reversed', ({ id }, version) => ctx.commands.dispatch(ReverseSeveranceProvision, { id, version, reason: str(ctx.body.reason).trim() }))

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteSeveranceProvision, { id: ctx.params.id! })
    return respond.redirect(ctx.url('severance-provisions.index'))
  } catch (error) {
    return form(ctx, await load(ctx), { failure: formFailure(error) })
  }
}
