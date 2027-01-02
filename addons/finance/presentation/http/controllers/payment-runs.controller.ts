/** Finans · Ödeme önerisi: vadesi gelen satıcı faturaları, seçim, toplu ödeme ve talimat dosyası. */
import { __, decimalText } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreatePaymentRun,
  DeletePaymentRun,
  GetPaymentRun,
  GetPaymentRunFile,
  GetTreasuryLookups,
  ListPaymentRuns,
  PostPaymentRun,
  UpdatePaymentRun,
} from '../../../contracts/index.ts'
import { STATUS } from '../accounts.ts'
import { dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'

type Extra = { failure?: FormFailure; values?: Record<string, string>; body?: Readonly<Record<string, unknown>> }
const PICK = 'pick_'
const AMOUNT = 'amount_'

async function list(ctx: HttpRequestContext, extra: Extra = {}, code?: number): Promise<HttpResponse> {
  const today = localDate(new Date())
  const [rows, canCreate] = await Promise.all([ctx.queries.ask(ListPaymentRuns, {}), ctx.can('finance.payment.create')])
  const accounts = canCreate ? (await ctx.queries.ask(GetTreasuryLookups, {})).accounts.filter((a) => a.type === 'current') : []
  return respond.view(
    'finance::payment-runs/index',
    {
      canCreate,
      accounts: accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.currencyCode})`, sublabel: a.code })),
      values: { bankAccountId: accounts.length === 1 ? accounts[0]!.id : '', dueUntil: /^\d{4}-\d{2}-\d{2}$/.test(str(ctx.query.dueUntil)) ? str(ctx.query.dueUntil) : today, date: today },
      rows: rows.map((r) => ({
        number: r.number,
        date: dmy(r.date),
        account: r.bankAccountName,
        dueUntil: dmy(r.dueUntil),
        partners: r.partnerCount,
        total: `${trMoney(r.total)} ${r.currencyCode}`,
        badge: STATUS[r.status],
        href: ctx.url('payment-runs.show', { id: r.id }),
      })),
      links: { create: ctx.url('payment-runs.store') },
      ...extra,
    },
    code
  )
}
export const index = (ctx: HttpRequestContext) => list(ctx)

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = { bankAccountId: str(ctx.body.bankAccountId), dueUntil: str(ctx.body.dueUntil), date: str(ctx.body.date) }
  try {
    const run = await ctx.commands.dispatch(CreatePaymentRun, { ...values, date: values.date || localDate(new Date()) })
    return respond.redirect(ctx.url('payment-runs.show', { id: run.id }))
  } catch (error) {
    return list(ctx, { failure: formFailure(error), values }, 422)
  }
}

async function detail(ctx: HttpRequestContext, extra: Extra = {}, code?: number): Promise<HttpResponse> {
  const id = ctx.params.id!
  const [r, canCreate, canPost] = await Promise.all([ctx.queries.ask(GetPaymentRun, { id }), ctx.can('finance.payment.create'), ctx.can('finance.payment.post')])
  const draft = r.status === 'draft'
  const today = localDate(new Date())
  const { body } = extra
  const url = (name: string) => ctx.url(`payment-runs.${name}`, { id })
  return respond.view(
    'finance::payment-runs/show',
    {
      run: { ...r, dueUntil: dmy(r.dueUntil), dateText: dmy(r.date), date: body ? str(body.date) : r.date, total: `${trMoney(r.total)} ${r.currencyCode}`, badge: STATUS[r.status] },
      editable: draft && canCreate,
      canPost: draft && canPost && canCreate,
      canFile: !draft && canPost,
      missing: r.partners.filter((p) => !p.iban && Number(p.total)).map((p) => p.partnerName).join(', '),
      partners: r.partners
        .filter((p) => draft || p.payment)
        .map((p) => ({
          name: p.partnerName,
          iban: p.iban,
          total: `${trMoney(p.total)} ${r.currencyCode}`,
          offset: Number(p.offset) ? `${trMoney(p.offset)} ${r.currencyCode}` : '',
          payment: p.payment ? { number: p.payment.number, href: ctx.url('payments.show', { id: p.payment.id }), badge: STATUS[p.payment.status] } : null,
          lines: p.lines
            .filter((l) => draft || l.selected)
            .map((l) => ({
              id: l.id,
              no: l.invoiceNo,
              href: ctx.url('bills.show', { id: l.invoiceId }),
              due: dmy(l.dueDate),
              late: draft && l.dueDate < today,
              residual: trMoney(l.residual),
              amountText: trMoney(l.amount),
              amount: body ? str(body[AMOUNT + l.id]) : decimalText(l.amount),
              picked: body ? PICK + l.id in body : l.selected,
              error: extra.failure?.fields[`lines.${l.id}.amount`] ?? '',
            })),
        })),
      links: { index: ctx.url('payment-runs.index'), update: url('update'), remove: url('delete'), pain001: `${url('file')}?format=pain001`, csv: `${url('file')}?format=csv` },
      ...(ctx.query.saved === '1' ? { saved: __('Seçim kaydedildi.') } : ctx.query.posted ? { saved: __('{posted} ödeme kesinleşti.', { posted: Number(ctx.query.posted) || 0 }) } : {}),
      ...extra,
    },
    code
  )
}
export const show = (ctx: HttpRequestContext) => detail(ctx)

/** Seçimi kaydeder; "Kesinleştir" ile gelirse ödemeleri de yazar. */
export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const { body } = ctx
  const lines = Object.keys(body)
    .filter((k) => k.startsWith(PICK))
    .map((k) => k.slice(PICK.length))
    .map((line) => ({ id: line, amount: str(body[AMOUNT + line]) }))
  try {
    const saved = await ctx.commands.dispatch(UpdatePaymentRun, { id, version: Number(body.version), date: str(body.date), lines })
    if (body.action !== 'post') return respond.redirect(`${ctx.url('payment-runs.show', { id })}?saved=1`)
    const posted = await ctx.commands.dispatch(PostPaymentRun, { id, version: saved.version })
    return respond.redirect(`${ctx.url('payment-runs.show', { id })}?posted=${posted.partnerCount}`)
  } catch (error) {
    return detail(ctx, { failure: formFailure(error), body }, 422)
  }
}

export async function remove(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeletePaymentRun, { id: ctx.params.id! })
    return respond.redirect(ctx.url('payment-runs.index'))
  } catch (error) {
    return detail(ctx, { failure: formFailure(error) }, 422)
  }
}

export async function file(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    const f = await ctx.queries.ask(GetPaymentRunFile, { id: ctx.params.id!, format: ctx.query.format === 'csv' ? 'csv' : 'pain001' })
    return { kind: 'download', filename: f.fileName, contentType: f.contentType, body: f.content }
  } catch (error) {
    return detail(ctx, { failure: formFailure(error) }, 422)
  }
}
