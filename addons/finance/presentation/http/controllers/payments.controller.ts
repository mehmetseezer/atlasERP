/**
 * Tahsilat ve ödeme ekranları (Modül Kitapçığı finance, "Ekranlar ve menü · Tahsilat ve ödeme"):
 * liste (avans süzgeciyle), kayıt (kimlik bandı, Genel, fatura dağıtımı, kapatmalar) ve süreç
 * düğmeleri. İki yön aynı denetleyiciyi paylaşır.
 */
import { __, translated } from '@atlas/kernel'
import { localDate, respond, toCsv, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CancelPayment,
  CreatePayment,
  DeletePayment,
  ExportPayments,
  GetInvoice,
  GetPayment,
  GetTreasuryLookups,
  GetVendorBill,
  ListPaymentPartners,
  PostPayment,
  UndoReconciliation,
  UpdatePayment,
  PagePayments,
  type PaymentAllocationInput,
  type PaymentDetailDto,
  type PaymentInput,
} from '../../../contracts/index.ts'
import { accountInput, accountOptions, accountValue, STATUS } from '../accounts.ts'
import { dmy, flag, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { invoiceHref, settlementRows } from '../settlements.ts'

const KINDS = translated({
  in: { direction: 'in', route: 'receipts', plural: 'Tahsilatlar', single: 'Tahsilat', file: 'tahsilatlar', invoice: 'Satış faturası' },
  out: { direction: 'out', route: 'payments', plural: 'Ödemeler', single: 'Ödeme', file: 'odemeler', invoice: 'Alış faturası' },
} as const)

type Values = Record<string, string>
const KEYS = ['partnerId', 'date', 'account', 'amount', 'reference', 'notes'] as const
const ALLOCATION = /^alloc_([0-9A-Za-z-]{1,64})_([0-9A-Za-z-]{0,64})$/

const bodyValues = (ctx: HttpRequestContext): Values => ({
  ...Object.fromEntries(KEYS.map((key) => [key, str(ctx.body[key])])),
  isAdvance: flag(ctx.body.isAdvance) ? 'true' : '',
  ...Object.fromEntries(
    Object.entries(ctx.body)
      .filter(([key]) => ALLOCATION.test(key))
      .map(([key, value]) => [key, str(value).trim()])
  ),
})

const valuesOf = (p: PaymentDetailDto): Values => ({
  partnerId: p.partnerId,
  date: p.date,
  account: accountValue(p),
  amount: p.amount.replace('.', ','),
  reference: p.reference,
  notes: p.notes,
  isAdvance: p.isAdvance ? 'true' : '',
  ...Object.fromEntries(
    p.allocations.map((a) => [`alloc_${a.invoiceId}_${a.installmentId ?? ''}`, a.amount.replace('.', ',')])
  ),
})

/** Form değerlerini komut girdisine çevirir; `keys` dağıtım hatalarını form alanına geri bağlar. */
function toInput(v: Values): { input: PaymentInput; keys: string[] } {
  const keys: string[] = []
  const allocations: PaymentAllocationInput[] = []
  for (const [key, amount] of Object.entries(v)) {
    const m = ALLOCATION.exec(key)
    if (!m || !amount) continue
    keys.push(key)
    allocations.push({ invoiceId: m[1]!, ...(m[2] ? { installmentId: m[2] } : {}), amount })
  }
  const input = {
    partnerId: v.partnerId ?? '',
    amount: v.amount ?? '',
    ...(v.date ? { date: v.date } : {}),
    ...accountInput(v.account ?? ''),
    isAdvance: v.isAdvance === 'true',
    reference: v.reference ?? '',
    notes: v.notes ?? '',
    allocations,
  }
  return { input, keys }
}

function withAllocationFields(failure: FormFailure, keys: readonly string[]): FormFailure {
  const fields: Record<string, string> = {}
  for (const [path, message] of Object.entries(failure.fields)) {
    const m = /^allocations\.(\d+)\./.exec(path)
    fields[(m && keys[Number(m[1])]) || path] = message
  }
  return { ...failure, fields }
}


/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'number', label: 'Numara' },
  { value: 'partner', label: 'Cari' },
  { value: 'partnerCode', label: 'Cari kodu' },
  { value: 'account', label: 'Kasa / banka' },
])
export function paymentController(direction: 'in' | 'out') {
  const k = KINDS[direction]
  const url = (ctx: HttpRequestContext, name: string, params?: Record<string, string>) =>
    ctx.url(`${k.route}.${name}`, params)

  async function load(ctx: HttpRequestContext): Promise<PaymentDetailDto> {
    return ctx.queries.ask(GetPayment, { id: ctx.params.id! })
  }

  const filterOf = (ctx: HttpRequestContext) => {
    const status = str(ctx.query.status)
    return {
      direction,
      ...(STATUS[status] ? { status: status as 'draft' } : {}),
      ...(ctx.query.open === '1' ? { open: true } : {}),
    }
  }

  async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
    const filter = filterOf(ctx)
    const grid = pageRequest(ctx.query, FIELDS)
    const [page, canCreate] = await Promise.all([
      ctx.queries.ask(PagePayments, { ...filter, grid }),
      ctx.can('finance.payment.create'),
    ])
    const all = url(ctx, 'index')
    const query = filter.open ? '?open=1' : filter.status ? `?status=${filter.status}` : ''
    const views = [
      { label: __('Tümü'), href: all, active: !query },
      ...Object.entries(STATUS).map(([value, s]) => ({
        label: s.text,
        href: `${all}?status=${value}`,
        active: filter.status === value,
      })),
      { label: __('Avanslar'), href: `${all}?open=1`, active: !!filter.open },
    ]
    return respond.view('finance::payments/index', {
      k,
      canCreate,
      views,
      active: views.find((x) => x.active)!.label,
      filtered: !!query,
      ...pageGrid(grid, page, FIELDS, (p) => ({
        id: p.id,
        number: p.number || __('Taslak'),
        partner: p.partnerName || p.partnerId,
        partnerCode: p.partnerCode,
        date: dmy(p.date),
        account: p.accountName,
        amount: `${trMoney(p.amount)} ${p.currencyCode}`,
        residual: Number(p.residual) > 0 ? `${trMoney(p.residual)} ${p.currencyCode}` : '–',
        badge: STATUS[p.status],
      })),
      links: {
        create: url(ctx, 'new'),
        all,
        export: `${url(ctx, 'export')}${query}`,
        show: (id: string) => url(ctx, 'show', { id }),
      },
    })
  }

  async function exportList(ctx: HttpRequestContext): Promise<HttpResponse> {
    const data = await ctx.queries.ask(ExportPayments, filterOf(ctx))
    return {
      kind: 'download',
      filename: `${k.file}-${localDate(new Date())}.csv`,
      contentType: 'text/csv; charset=utf-8',
      body: toCsv(
        data.columns.map((c) => c.label),
        data.rows.map((r) => data.columns.map((c) => r[c.key] ?? ''))
      ),
    }
  }

  async function form(
    ctx: HttpRequestContext,
    doc: PaymentDetailDto | undefined,
    values: Values,
    extra: { failure?: FormFailure; saved?: string },
    status?: number
  ): Promise<HttpResponse> {
    const [accounts, partners, canCreate, canPost, canCancel] = await Promise.all([
      ctx.queries.ask(GetTreasuryLookups, {}),
      ctx.queries.ask(ListPaymentPartners, {}),
      ctx.can('finance.payment.create'),
      ctx.can('finance.payment.post'),
      ctx.can('finance.payment.cancel'),
    ])
    const s = doc?.status ?? 'draft'
    const editable = s === 'draft' && canCreate
    const blocked = direction === 'in' ? ['credit_card', 'loan'] : ['loan']
    return respond.view(
      'finance::payments/form',
      {
        k,
        doc: doc ?? null,
        values,
        editable,
        ...extra,
        canPost: !!doc && s === 'draft' && canPost,
        canCancel: s === 'posted' && canCancel,
        canUndo: s === 'posted' && canPost,
        badge: doc ? STATUS[doc.status] : null,
        text: doc
          ? {
              date: dmy(doc.date),
              amount: `${trMoney(doc.amount)} ${doc.currencyCode}`,
              residual: Number(doc.residual) > 0 ? `${trMoney(doc.residual)} ${doc.currencyCode}` : '',
              local:
                doc.currencyCode === 'TRY' ? '' : `${trMoney(doc.amountLocal)} TRY (kur ${doc.rate.replace('.', ',')})`,
              partnerHref: `/finance/partners/${doc.partnerId}`,
            }
          : null,
        candidates: (doc?.candidates ?? []).map((c) => ({
          key: `alloc_${c.docId}_${c.installmentId ?? ''}`,
          no: c.docNo,
          href: invoiceHref(c.docId, c.invoiceType),
          date: dmy(c.date),
          due: dmy(c.dueDate),
          residual: trMoney(c.residual),
        })),
        settlements: settlementRows(doc?.settlements ?? [], doc?.id),
        options: {
          partners: partners.map((p) => ({ value: p.id, label: p.name, sublabel: p.code })),
          accounts: accountOptions(accounts.accounts.filter((a) => !blocked.includes(a.type))),
        },
        links: {
          index: url(ctx, 'index'),
          action: doc ? url(ctx, 'update', { id: doc.id }) : url(ctx, 'store'),
          act: (action: string) => (doc ? url(ctx, 'act', { id: doc.id, action }) : ''),
          undo: (settlementId: string) => (doc ? url(ctx, 'undo', { id: doc.id, settlementId }) : ''),
        },
      },
      status
    )
  }

  /** `?invoice=` faturadan gelir: cari, kalan tutar ve o faturaya dağıtım önceden doldurulur. */
  async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
    const values: Values = { partnerId: str(ctx.query.partner) }
    const invoiceId = str(ctx.query.invoice)
    if (invoiceId) {
      // İade faturası ters yöndedir: satış iadesi ödenir, alış iadesi tahsil edilir.
      const sales = str(ctx.query.side) ? ctx.query.side === 'sales' : direction === 'in'
      const invoice = await ctx.queries.ask(sales ? GetInvoice : GetVendorBill, { id: invoiceId })
      const amount = invoice.residual.replace('.', ',')
      values.partnerId = invoice.partnerId
      values.amount = amount
      values[`alloc_${invoice.id}_`] = amount
    }
    return form(ctx, undefined, values, {})
  }

  async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
    const v = bodyValues(ctx)
    const { input, keys } = toInput(v)
    try {
      const doc = await ctx.commands.dispatch(CreatePayment, { ...input, direction })
      return respond.redirect(`${url(ctx, 'show', { id: doc.id })}?saved=created`)
    } catch (error) {
      return form(ctx, undefined, v, { failure: withAllocationFields(formFailure(error), keys) }, 422)
    }
  }

  const SAVED: Record<string, string> = {
    created: __('Taslak açıldı. İsterseniz faturalara dağıtın, sonra kesinleştirin.'),
    header: __('Kayıt güncellendi.'),
    post: __('{single} kesinleşti.', { single: k.single }),
    cancel: __('{single} iptal edildi; kapatmalar geri alındı, cari hesaba ve kasa/bankaya ters kayıt yazıldı.', { single: k.single }),
    undo: __('Kapatma geri alındı; fatura kalanı yeniden açıldı.'),
  }

  async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
    const doc = await load(ctx)
    const saved = SAVED[str(ctx.query.saved)]
    return form(ctx, doc, valuesOf(doc), saved ? { saved } : {})
  }

  async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
    const v = bodyValues(ctx)
    const { input, keys } = toInput(v)
    try {
      await ctx.commands.dispatch(UpdatePayment, { ...input, id: ctx.params.id!, version: Number(ctx.body.version) })
      return respond.redirect(`${url(ctx, 'show', { id: ctx.params.id! })}?saved=header`)
    } catch (error) {
      return form(ctx, await load(ctx), v, { failure: withAllocationFields(formFailure(error), keys) }, 422)
    }
  }

  /** Kesinleştir, iptal et, taslağı sil. */
  async function act(ctx: HttpRequestContext): Promise<HttpResponse> {
    const doc = await load(ctx)
    const action = ctx.params.action ?? ''
    const ref = { id: doc.id, version: Number(ctx.body.version) || doc.version }
    try {
      if (action === 'post') await ctx.commands.dispatch(PostPayment, ref)
      else if (action === 'cancel') await ctx.commands.dispatch(CancelPayment, { ...ref, reason: str(ctx.body.reason) })
      else if (action === 'delete') {
        await ctx.commands.dispatch(DeletePayment, { id: doc.id })
        return respond.redirect(url(ctx, 'index'))
      }
      return respond.redirect(`${url(ctx, 'show', { id: doc.id })}?saved=${action}`)
    } catch (error) {
      return form(ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
    }
  }

  async function undo(ctx: HttpRequestContext): Promise<HttpResponse> {
    const doc = await load(ctx)
    try {
      await ctx.commands.dispatch(UndoReconciliation, { id: ctx.params.settlementId! })
      return respond.redirect(`${url(ctx, 'show', { id: doc.id })}?saved=undo#settlements`)
    } catch (error) {
      return form(ctx, doc, valuesOf(doc), { failure: formFailure(error) }, 422)
    }
  }

  return { index, exportList, create, store, show, update, act, undo }
}
