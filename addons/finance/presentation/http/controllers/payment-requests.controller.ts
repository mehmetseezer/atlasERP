/** Finans · Ödeme talepleri: bordro gibi modüllerin açtığı talepler, seçilenler tek fişle ödenir. */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetTreasuryLookups, ListPaymentRequests, PayPaymentRequests, PaymentRequestStatusOptions, type PaymentRequestStatus } from '../../../contracts/index.ts'
import { accountInput, accountOptions } from '../accounts.ts'
import { dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'

const PICK = 'pick_'
const picked = (body: Readonly<Record<string, unknown>>) => Object.keys(body).filter((key) => key.startsWith(PICK)).map((key) => key.slice(PICK.length))

async function list(ctx: HttpRequestContext, extra: { failure?: FormFailure; values?: Record<string, string>; picks?: readonly string[] } = {}, code?: number): Promise<HttpResponse> {
  const status = (PaymentRequestStatusOptions.find((o) => o.value === ctx.query.status)?.value ?? 'open') as PaymentRequestStatus
  const [rows, canPay] = await Promise.all([ctx.queries.ask(ListPaymentRequests, { status }), ctx.can('finance.payment-request.pay')])
  const payable = canPay && status === 'open' && rows.length > 0
  const today = localDate(new Date())
  const base = ctx.url('payment-requests.index')
  return respond.view(
    'finance::payment-requests/index',
    {
      payable,
      accounts: payable ? accountOptions((await ctx.queries.ask(GetTreasuryLookups, {})).accounts.filter((a) => a.currencyCode === 'TRY')) : [],
      values: { date: today, account: '' },
      failure: null,
      done: ctx.query.paid ? __('{paid} talep ödendi.', { paid: Number(ctx.query.paid) || 0 }) : '',
      rows: rows.map((r) => ({
        ...r,
        amount: trMoney(r.amount),
        dueDate: dmy(r.dueDate),
        late: r.status === 'open' && r.dueDate < today,
        // Hatada seçim korunur; ilk açılışta vadesi gelenler seçilidir.
        picked: extra.picks ? extra.picks.includes(r.id) : r.dueDate <= today,
        entry: r.cashEntryId ? ctx.url('cash-entries.show', { id: r.cashEntryId }) : '',
      })),
      views: PaymentRequestStatusOptions.map((o) => ({ label: o.label, href: `${base}?status=${o.value}`, active: o.value === status })),
      active: PaymentRequestStatusOptions.find((o) => o.value === status)!.label,
      links: { pay: ctx.url('payment-requests.pay') },
      ...extra,
    },
    code
  )
}

export const index = (ctx: HttpRequestContext) => list(ctx)

export async function pay(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = { date: str(ctx.body.date), account: str(ctx.body.account) }
  const ids = picked(ctx.body)
  if (!ids.length) return list(ctx, { failure: { message: __('Listeden en az bir talep seçin.'), fields: {} }, values, picks: ids }, 422)
  try {
    const { paid } = await ctx.commands.dispatch(PayPaymentRequests, { ids, ...accountInput(values.account), ...(values.date ? { date: values.date } : {}) })
    return respond.redirect(`${ctx.url('payment-requests.index')}?paid=${paid}`)
  } catch (error) {
    return list(ctx, { failure: formFailure(error), values, picks: ids }, 422)
  }
}
