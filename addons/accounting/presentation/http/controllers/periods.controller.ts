/** Genel muhasebe · Dönem · Mali yıllar ve dönemler: yıl açma, kilitleme ve yeniden açma. */
import { __, translated } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ChangeCostSet,
  ListFiscalYears,
  LockPeriod,
  OpenFiscalYear,
  ReopenPeriod,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { COST_SET, PERIOD_STATUS, toOptions } from '../labels.ts'
import { page as closePage } from './period-close.controller.ts'

type Extra = { failure?: FormFailure; saved?: string; values?: { year: string; costSet: string } }

const SAVED: Record<string, string> = translated({
  year: 'Mali yıl açıldı.',
  'cost-set': 'Maliyet hesapları seçeneği değişti.',
  lock: 'Dönem kilidi kaydedildi.',
  reopen: 'Dönem yeniden açıldı.',
})

async function page(ctx: HttpRequestContext, extra: Extra, status?: number): Promise<HttpResponse> {
  const [years, canSetup, canLock, canReopen, canClose] = await Promise.all([
    ctx.queries.ask(ListFiscalYears, {}),
    ctx.can('accounting.settings.manage'),
    ctx.can('accounting.period.lock'),
    ctx.can('accounting.period.reopen'),
    ctx.can('accounting.report.read'),
  ])
  const next = years.length ? years[0]!.year + 1 : Number(localDate(new Date()).slice(0, 4))
  return respond.view(
    'accounting::periods/index',
    {
      ...extra,
      canSetup,
      canLock,
      canReopen,
      values: extra.values ?? { year: String(next), costSet: years[0]?.costSet ?? '7A' },
      costSets: toOptions(COST_SET),
      years: years.map((y) => ({
        id: y.id,
        year: y.year,
        version: y.version,
        costSet: y.costSet,
        costSetText: COST_SET[y.costSet],
        closed: y.status === 'closed',
        costSetUrl:
          canSetup && y.periods.every((p) => p.entryCount === 0) ? ctx.url('years.cost-set', { id: y.id }) : '',
        periods: y.periods.map((p) => ({
          name: p.name,
          href: canClose ? ctx.url('periods.show', { id: p.id }) : '',
          version: p.version,
          badge: PERIOD_STATUS[p.status],
          status: p.status,
          financeLocked: p.lockedModules.includes('finance'),
          entries: p.entryCount,
          drafts: p.draftCount,
          lockUrl: ctx.url('periods.lock', { id: p.id }),
          reopenUrl: ctx.url('periods.reopen', { id: p.id }),
        })),
      })),
      links: { openYear: ctx.url('years.store') },
    },
    status
  )
}

export const index = (ctx: HttpRequestContext) => {
  const saved = SAVED[str(ctx.query.saved)]
  return page(ctx, saved ? { saved } : {})
}

async function run(ctx: HttpRequestContext, saved: string, action: () => Promise<unknown>, extra: Extra = {}) {
  // Ay kapanışı sayfasından gelen işlem oraya döner.
  const fromClose = str(ctx.body.from) === 'close'
  try {
    await action()
    return respond.redirect(`${fromClose ? ctx.url('periods.show', { id: ctx.params.id! }) : ctx.url('periods.index')}?saved=${saved}`)
  } catch (error) {
    if (fromClose) return closePage(ctx, formFailure(error))
    return page(ctx, { ...extra, failure: rowFailure(formFailure(error)) }, 422)
  }
}
/** Satır içi formların alan hatası sayfa başındaki iletide görünür. */
const rowFailure = (f: FormFailure): FormFailure => {
  const field = f.fields.reason ? __('Yeniden açma gerekçesi {reason}.', { reason: f.fields.reason }) : (f.fields.modules ?? f.fields.mode)
  return field ? { ...f, message: field } : f
}
const ref = (ctx: HttpRequestContext) => ({ id: ctx.params.id!, version: Number(ctx.body.version) })

export const openYear = (ctx: HttpRequestContext) => {
  const values = { year: str(ctx.body.year), costSet: str(ctx.body.costSet) }
  return run(
    ctx,
    'year',
    () => ctx.commands.dispatch(OpenFiscalYear, { year: Number(values.year), costSet: values.costSet as '7A' }),
    { values }
  )
}
export const changeCostSet = (ctx: HttpRequestContext) =>
  run(ctx, 'cost-set', () =>
    ctx.commands.dispatch(ChangeCostSet, { ...ref(ctx), costSet: str(ctx.body.costSet) as '7A' })
  )
export const lock = (ctx: HttpRequestContext) => {
  const mode = str(ctx.body.mode) as 'soft'
  return run(ctx, 'lock', () => ctx.commands.dispatch(LockPeriod, { ...ref(ctx), mode, modules: ['finance'], withEmpty: str(ctx.body.from) === 'close' }))
}
export const reopen = (ctx: HttpRequestContext) =>
  run(ctx, 'reopen', () => ctx.commands.dispatch(ReopenPeriod, { ...ref(ctx), reason: str(ctx.body.reason) }))
