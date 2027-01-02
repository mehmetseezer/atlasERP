/** Bordro · Sürekli ödeme ve kesintiler (ADR-0085). */
import { NotFoundError, __, dateText } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { AddRecurringItems, DeleteRecurringItem, ListItems, ListPayrollPeople, ListRecurringItems, RecurringBasisOptions, UpdateRecurringItem, type RecurringBasis, type RecurringItemDto } from '../../../contracts/index.ts'
import { formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'

const PREFIX = 'recurring-items'
const month = () => localDate(new Date()).slice(0, 7)
const basisLabel = (r: RecurringItemDto) => RecurringBasisOptions.find((o) => o.value === r.basis)?.label ?? ''
const span = (r: RecurringItemDto) => (r.toMonth ? `${dateText(r.fromMonth)} - ${dateText(r.toMonth)}` : __('{month} ayından beri', { month: dateText(r.fromMonth) }))

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, canManage] = await Promise.all([ctx.queries.ask(ListRecurringItems, {}), ctx.can('payroll.recurring-item.manage')])
  const ended = ctx.query.show === 'ended'
  const rows = all.filter((r) => (!!r.toMonth && r.toMonth < month()) === ended).sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'tr'))
  return respond.view('payroll::recurring/index', {
    saved: ctx.query.added ? __('{count} kişiye eklendi.', { count: Number(ctx.query.added) || 0 }) : ctx.query.saved ? __('Kaydedildi.') : '',
    ended,
    endedCount: all.filter((r) => r.toMonth && r.toMonth < month()).length,
    rows: rows.map((r) => ({ href: canManage ? ctx.url(`${PREFIX}.edit`, { id: r.id }) : '', name: r.employeeName, item: r.itemName, kind: r.kind === 'deduction' ? __('Kesinti') : __('Ödeme'), amount: trMoney(r.amount), basis: basisLabel(r), span: span(r), note: r.note })),
    links: { index: ctx.url(`${PREFIX}.index`), create: canManage ? ctx.url(`${PREFIX}.new`) : '' },
  })
}

const FIELDS = ['itemId', 'amount', 'basis', 'fromMonth', 'toMonth', 'note'] as const
type Values = Record<(typeof FIELDS)[number], string>
const read = (ctx: HttpRequestContext) => Object.fromEntries(FIELDS.map((f) => [f, str(ctx.body[f]).trim()])) as Values
const chosenIds = (ctx: HttpRequestContext) => (Array.isArray(ctx.body.employeeIds) ? ctx.body.employeeIds : [ctx.body.employeeIds]).filter((x): x is string => typeof x === 'string' && !!x)

async function addPage(ctx: HttpRequestContext, values: Values, extra: { failure?: FormFailure; skipped?: readonly string[]; added?: number } = {}): Promise<HttpResponse> {
  const [items, people] = await Promise.all([ctx.queries.ask(ListItems, {}), ctx.queries.ask(ListPayrollPeople, {})])
  const chosen = new Set(extra.skipped ? [] : chosenIds(ctx))
  return respond.view(
    'payroll::recurring/new',
    {
      values,
      failure: extra.failure ?? null,
      saved: extra.added ? __('{count} kişiye eklendi.', { count: extra.added }) : '',
      skipped: extra.skipped ?? [],
      people: people.map((p) => ({ ...p, chosen: chosen.has(p.employeeId) })),
      options: { itemId: items.filter((i) => i.isActive).map((i) => ({ value: i.id, label: `${i.name} (${i.kind === 'deduction' ? __('kesinti') : __('ödeme')})` })), basis: RecurringBasisOptions },
      links: { index: ctx.url(`${PREFIX}.index`), action: ctx.url(`${PREFIX}.store`) },
    },
    extra.failure ? 422 : 200
  )
}
export const create = (ctx: HttpRequestContext) => addPage(ctx, { itemId: '', amount: '', basis: 'fixed', fromMonth: month(), toMonth: '', note: '' })

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const { added, skipped } = await ctx.commands.dispatch(AddRecurringItems, { employeeIds: chosenIds(ctx), itemId: v.itemId, amount: v.amount, basis: v.basis as RecurringBasis, fromMonth: v.fromMonth, ...(v.toMonth ? { toMonth: v.toMonth } : {}), note: v.note })
    return skipped.length ? await addPage(ctx, v, { added, skipped }) : respond.redirect(`${ctx.url(`${PREFIX}.index`)}?added=${added}`)
  } catch (error) {
    return addPage(ctx, v, { failure: formFailure(error) })
  }
}

async function editPage(ctx: HttpRequestContext, values?: Pick<Values, 'amount' | 'toMonth' | 'note'>, failure?: FormFailure): Promise<HttpResponse> {
  const r = (await ctx.queries.ask(ListRecurringItems, {})).find((x) => x.id === ctx.params.id)
  if (!r) throw new NotFoundError(__('Sürekli ödeme bulunamadı.'))
  return respond.view(
    'payroll::recurring/edit',
    {
      record: { ...r, basisLabel: basisLabel(r), from: dateText(r.fromMonth) },
      values: values ?? { amount: r.amount.replace('.', ','), toMonth: r.toMonth ?? '', note: r.note },
      failure: failure ?? null,
      links: { index: ctx.url(`${PREFIX}.index`), action: ctx.url(`${PREFIX}.update`, { id: r.id }), remove: r.isUsed ? '' : ctx.url(`${PREFIX}.destroy`, { id: r.id }) },
    },
    failure ? 422 : 200
  )
}
export const edit = (ctx: HttpRequestContext) => editPage(ctx)

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateRecurringItem, { id: ctx.params.id!, version: Number(ctx.body.version), amount: v.amount, ...(v.toMonth ? { toMonth: v.toMonth } : {}), note: v.note })
    return respond.redirect(`${ctx.url(`${PREFIX}.index`)}?saved=1`)
  } catch (error) {
    return editPage(ctx, v, formFailure(error))
  }
}
export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteRecurringItem, { id: ctx.params.id! })
    return respond.redirect(`${ctx.url(`${PREFIX}.index`)}?saved=1`)
  } catch (error) {
    return editPage(ctx, undefined, formFailure(error))
  }
}
