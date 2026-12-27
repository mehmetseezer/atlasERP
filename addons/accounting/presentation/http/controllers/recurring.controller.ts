/** Genel muhasebe · Fişler · Dağıtım şablonları. */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateRecurringEntry,
  DeleteRecurringEntry,
  GetEntryLookups,
  GetRecurringEntry,
  ListRecurringEntries,
  RunRecurringEntries,
  SetRecurringEntryStopped,
  type RecurringEntryInput,
  type RecurringRunDto,
} from '../../../contracts/index.ts'
import { dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { ENTRY_STATUS, RECURRING_KIND, RECURRING_STATUS, toOptions } from '../labels.ts'

const month = (m: string) => m.split('-').reverse().join('.')
const thisMonth = () => localDate(new Date()).slice(0, 7)

function resultText(r: RecurringRunDto): string {
  if (!r.posted && !r.drafts) return r.skipped.length ? '' : __('Bu aya kadar yazılmamış taksit yok.')
  return [
    ...(r.posted ? [__('{posted} fiş kesinleşti.', { posted: r.posted })] : []),
    ...(r.drafts ? [__('{drafts} fiş onay eşiğinde olduğu için taslak açıldı; fiş ekranından kesinleştirin.', { drafts: r.drafts })] : []),
  ].join(' ')
}

async function list(ctx: HttpRequestContext, extra: { failure?: FormFailure; result?: RecurringRunDto; until?: string } = {}): Promise<HttpResponse> {
  const [rows, canCreate, canPost] = await Promise.all([
    ctx.queries.ask(ListRecurringEntries, {}),
    ctx.can('accounting.entry.create'),
    ctx.can('accounting.entry.post'),
  ])
  const saved = extra.result ? resultText(extra.result) : ctx.query.deleted === '1' ? __('Şablon silindi.') : ''
  return respond.view(
    'accounting::recurring/index',
    {
      canCreate,
      canPost,
      ...(extra.failure ? { failure: extra.failure } : {}),
      ...(saved ? { saved } : {}),
      skipped: (extra.result?.skipped ?? []).map((s) => `${s.name}, ${dmy(s.date)}: ${s.reason}`),
      until: extra.until ?? thisMonth(),
      rows: rows.map((r) => ({
        name: r.name,
        accounts: `${r.accountFrom} → ${r.accountTo}`,
        center: r.costCenterCode,
        total: trMoney(r.total),
        posted: trMoney(r.postedTotal),
        progress: `${r.postedCount} / ${r.months}`,
        start: month(r.startMonth),
        badge: RECURRING_STATUS[r.status],
        href: ctx.url('recurring.show', { id: r.id }),
      })),
      links: { create: ctx.url('recurring.new'), run: ctx.url('recurring.run') },
    },
    extra.failure ? 422 : 200
  )
}
export const index = (ctx: HttpRequestContext) => list(ctx)

export async function run(ctx: HttpRequestContext): Promise<HttpResponse> {
  const until = str(ctx.body.until)
  try {
    return await list(ctx, { result: await ctx.commands.dispatch(RunRecurringEntries, { until }), until })
  } catch (error) {
    return list(ctx, { failure: formFailure(error), until })
  }
}

type Values = Record<'name' | 'kind' | 'accountFrom' | 'accountTo' | 'costCenterId' | 'total' | 'startMonth' | 'months', string>

async function form(ctx: HttpRequestContext, values: Values, failure?: FormFailure): Promise<HttpResponse> {
  const l = await ctx.queries.ask(GetEntryLookups, {})
  const options = (test: RegExp) => l.accounts.filter((a) => test.test(a.code)).map((a) => ({ value: a.code, label: `${a.code} ${a.name}` }))
  return respond.view(
    'accounting::recurring/form',
    {
      values,
      ...(failure ? { failure } : {}),
      kinds: toOptions(RECURRING_KIND),
      from: options(/^[1-5]/),
      to: options(/^[67]/),
      centers: l.costCenters.map((c) => ({ value: c.id, label: `${c.code} ${c.name}` })),
      links: { index: ctx.url('recurring.index'), action: ctx.url('recurring.store') },
    },
    failure ? 422 : 200
  )
}
export const create = (ctx: HttpRequestContext) =>
  form(ctx, { name: '', kind: 'expense', accountFrom: '', accountTo: '', costCenterId: '', total: '', startMonth: thisMonth(), months: '12' })

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const b = ctx.body
  const values: Values = {
    name: str(b.name),
    kind: str(b.kind),
    accountFrom: str(b.accountFrom),
    accountTo: str(b.accountTo),
    costCenterId: str(b.costCenterId),
    total: str(b.total).trim(),
    startMonth: str(b.startMonth),
    months: str(b.months),
  }
  try {
    const { costCenterId, ...rest } = values
    const doc = await ctx.commands.dispatch(CreateRecurringEntry, {
      ...rest,
      kind: values.kind as RecurringEntryInput['kind'],
      months: Number(values.months),
      ...(costCenterId ? { costCenterId } : {}),
    })
    return respond.redirect(`${ctx.url('recurring.show', { id: doc.id })}?saved=1`)
  } catch (error) {
    return form(ctx, values, formFailure(error))
  }
}

async function page(ctx: HttpRequestContext, failure?: FormFailure): Promise<HttpResponse> {
  const id = ctx.params.id!
  const [r, canCreate] = await Promise.all([ctx.queries.ask(GetRecurringEntry, { id }), ctx.can('accounting.entry.create')])
  return respond.view(
    'accounting::recurring/show',
    {
      ...(failure ? { failure } : {}),
      ...(!failure && ctx.query.saved === '1' ? { saved: __('Şablon kaydedildi.') } : {}),
      name: r.name,
      version: r.version,
      stopped: r.status === 'stopped',
      canStop: canCreate && r.status !== 'done',
      canDelete: canCreate && r.installments.every((i) => !i.entry),
      badge: RECURRING_STATUS[r.status],
      meta: [
        { text: RECURRING_KIND[r.kind] },
        { text: `${r.accountFrom} ${r.accountFromName} → ${r.accountTo} ${r.accountToName}` },
        ...(r.costCenterCode ? [{ text: __('Masraf merkezi {costCenterCode}', { costCenterCode: r.costCenterCode }) }] : []),
      ],
      tiles: [
        { title: __('Dağıtılacak tutar'), value: trMoney(r.total), icon: 'ti ti-coin' },
        { title: __('Dağıtılan'), value: trMoney(r.postedTotal), icon: 'ti ti-circle-check' },
        { title: __('Yazılan ay'), value: `${r.postedCount} / ${r.months}`, icon: 'ti ti-calendar' },
      ],
      rows: r.installments.map((i) => ({
        no: i.no,
        date: dmy(i.date),
        amount: trMoney(i.amount),
        entry: i.entry
          ? { text: i.entry.number || __('Taslak fiş'), href: ctx.url('entries.show', { id: i.entry.id }), badge: ENTRY_STATUS[i.entry.status] }
          : null,
      })),
      links: {
        index: ctx.url('recurring.index'),
        stop: ctx.url('recurring.stop', { id }),
        remove: ctx.url('recurring.destroy', { id }),
      },
    },
    failure ? 422 : 200
  )
}
export const show = (ctx: HttpRequestContext) => page(ctx)

export async function stop(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    await ctx.commands.dispatch(SetRecurringEntryStopped, { id, version: Number(ctx.body.version), stopped: ctx.body.stopped === '1' })
  } catch (error) {
    return page(ctx, formFailure(error))
  }
  return respond.redirect(`${ctx.url('recurring.show', { id })}?saved=1`)
}
export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteRecurringEntry, { id: ctx.params.id! })
  } catch (error) {
    return page(ctx, formFailure(error))
  }
  return respond.redirect(`${ctx.url('recurring.index')}?deleted=1`)
}
