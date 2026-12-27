/** Finans · Kur farkları raporu, kur farkı faturası ve dönem sonu değerleme. */
import { __, translated, decimalText } from '@atlas/kernel'
import { respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CancelFxRevaluation,
  CreateFxInvoice,
  GetFxDifferences,
  GetFxRevaluation,
  ListFxRevaluations,
  PostFxRevaluation,
  PreviewFxRevaluation,
  type FxRevaluationLineDto,
} from '../../../contracts/index.ts'
import { dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const KIND = translated({ customer: 'Alıcı', supplier: 'Satıcı', cashbox: 'Kasa', bank: 'Banka' } as const)
const DIFFERENCE = translated({
  posted: { text: 'Kaydedildi', variant: 'info' },
  invoiced: { text: 'Faturalandı', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'neutral' },
} as const)
const REVALUATION = translated({
  posted: { text: 'Kaydedildi', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'neutral' },
} as const)
type Extra = { failure?: FormFailure; reason?: string }

const invoicePath = (type: 'sale' | 'purchase') => (type === 'sale' ? 'invoices.show' : 'bills.show')
const rateText = (rate: string) => decimalText(rate)

// --- Kur farkları -------------------------------------------------------------------------------

function period(ctx: HttpRequestContext) {
  const [from, to] = [str(ctx.query.from), str(ctx.query.to)].map((v) => (DATE.test(v) ? v : ''))
  if (from && to && from > to) return { from: to, to: from }
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) }
}

async function report(ctx: HttpRequestContext, extra: Extra = {}, status?: number): Promise<HttpResponse> {
  const [r, canManage] = await Promise.all([ctx.queries.ask(GetFxDifferences, period(ctx)), ctx.can('finance.fx.manage')])
  return respond.view(
    'finance::reports/fx',
    {
      from: r.from,
      to: r.to,
      periodText: `${dmy(r.from)} – ${dmy(r.to)}`,
      gain: trMoney(r.gain),
      loss: trMoney(r.loss),
      canManage,
      rows: r.rows.map((d) => ({
        number: d.number,
        date: dmy(d.date),
        partner: d.partnerName,
        description: d.description,
        currency: `${trMoney(d.amountCurrency)} ${d.currencyCode}`,
        amount: trMoney(d.amount),
        badge: DIFFERENCE[d.status],
        invoice: d.invoice ? { text: d.invoice.number || __('Taslak'), href: ctx.url(invoicePath(d.invoice.type), { id: d.invoice.id }) } : null,
        create: canManage && d.canInvoice ? ctx.url('reports.fx-invoice', { id: d.id }) : '',
      })),
      links: {
        self: ctx.url('reports.fx'),
        export: `${ctx.url('reports.fx-export')}?from=${r.from}&to=${r.to}`,
        revaluations: ctx.url('fx-revaluations.index'),
      },
      ...extra,
    },
    status
  )
}
export const differences = (ctx: HttpRequestContext) => report(ctx)

export async function differencesExport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetFxDifferences, period(ctx))
  return {
    kind: 'download',
    filename: `kur-farklari-${r.from}-${r.to}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv(
      [__('Tarih'), __('Kayıt no'), __('Cari'), __('Kapanan belgeler'), __('Döviz tutarı'), __('Para birimi'), __('Kur farkı (TRY)'), __('Durum'), __('Fatura')],
      r.rows.map((d) => [d.date, d.number, d.partnerName, d.description, d.amountCurrency, d.currencyCode, d.amount, DIFFERENCE[d.status].text, d.invoice?.number ?? ''])
    ),
  }
}

export async function createInvoice(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    const r = await ctx.commands.dispatch(CreateFxInvoice, { id: ctx.params.id! })
    return respond.redirect(ctx.url(invoicePath(r.type), { id: r.invoiceId }))
  } catch (error) {
    return report(ctx, { failure: formFailure(error) }, 422)
  }
}

// --- Dönem sonu değerleme -----------------------------------------------------------------------

const lineView = (l: FxRevaluationLineDto) => ({
  kind: KIND[l.kind],
  name: l.name,
  amount: trMoney(l.amountCurrency),
  carrying: trMoney(l.carrying),
  valued: trMoney(l.valued),
  difference: trMoney(l.difference),
})

async function list(ctx: HttpRequestContext, date: string, extra: Extra = {}, status?: number): Promise<HttpResponse> {
  const [rows, preview] = await Promise.all([
    ctx.queries.ask(ListFxRevaluations, {}),
    DATE.test(date) ? ctx.queries.ask(PreviewFxRevaluation, { date }) : undefined,
  ])
  return respond.view(
    'finance::fx-revaluations/index',
    {
      date,
      preview: preview?.currencies.map((c) => ({
        currency: c.currencyCode,
        title: c.rate ? __('{currencyCode} · kur {rate}', { currencyCode: c.currencyCode, rate: rateText(c.rate) }) : c.currencyCode,
        problem: c.problem,
        gain: trMoney(c.gain),
        loss: trMoney(c.loss),
        lines: c.lines.map(lineView),
      })) ?? null,
      canPost: !!preview?.currencies.length && preview.currencies.every((c) => !c.problem),
      rows: rows.map((r) => ({
        number: r.number,
        date: dmy(r.date),
        currency: r.currencyCode,
        rate: rateText(r.rate),
        gain: trMoney(r.gain),
        loss: trMoney(r.loss),
        badge: REVALUATION[r.status],
        href: ctx.url('fx-revaluations.show', { id: r.id }),
      })),
      links: { self: ctx.url('fx-revaluations.index'), post: ctx.url('fx-revaluations.store'), report: ctx.url('reports.fx') },
      ...(ctx.query.saved ? { saved: __('Değerleme kaydedildi.') } : {}),
      ...extra,
    },
    status
  )
}
export const revaluations = (ctx: HttpRequestContext) => list(ctx, str(ctx.query.date))

export async function postRevaluation(ctx: HttpRequestContext): Promise<HttpResponse> {
  const date = str(ctx.body.date)
  try {
    await ctx.commands.dispatch(PostFxRevaluation, { date })
    return respond.redirect(`${ctx.url('fx-revaluations.index')}?saved=1`)
  } catch (error) {
    return list(ctx, date, { failure: formFailure(error) }, 422)
  }
}

async function detail(ctx: HttpRequestContext, extra: Extra = {}, status?: number): Promise<HttpResponse> {
  const id = ctx.params.id!
  const r = await ctx.queries.ask(GetFxRevaluation, { id })
  return respond.view(
    'finance::fx-revaluations/show',
    {
      revaluation: { ...r, date: dmy(r.date), rate: rateText(r.rate), gain: trMoney(r.gain), loss: trMoney(r.loss), badge: REVALUATION[r.status] },
      lines: r.lines.map(lineView),
      reason: '',
      links: { index: ctx.url('fx-revaluations.index'), cancel: ctx.url('fx-revaluations.cancel', { id }) },
      ...extra,
    },
    status
  )
}
export const revaluation = (ctx: HttpRequestContext) => detail(ctx)

export async function cancelRevaluation(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const reason = str(ctx.body.reason)
  try {
    await ctx.commands.dispatch(CancelFxRevaluation, { id, version: Number(ctx.body.version), reason })
    return respond.redirect(ctx.url('fx-revaluations.show', { id }))
  } catch (error) {
    return detail(ctx, { failure: formFailure(error), reason }, 422)
  }
}
