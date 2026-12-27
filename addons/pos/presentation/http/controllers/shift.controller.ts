/** Perakende satış · Vardiyalar: liste ve vardiya özeti. Vardiya kasa ekranından açılır ve kapanır. */
import { __ } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetShiftDetail, PageShifts, RetryShiftPosting, SetZReport, ShiftStatusOptions, type ShiftStatus } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { labelOf, moment, money } from '../format.ts'
import { posNames } from '../names.ts'

const PREFIX = 'shifts'
const BADGE: Readonly<Record<ShiftStatus, string>> = { open: 'info', closing: 'warning', closed: 'success' }
export const shiftBadge = (status: ShiftStatus | null) => ({ text: labelOf(ShiftStatusOptions, status), variant: status ? BADGE[status] : 'neutral' })

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [names, canExport, canSell] = await Promise.all([posNames(ctx), ctx.can('pos.shift.export'), ctx.can('pos.terminal.sell')])
  const fields = [
    { value: 'number', label: __('Vardiya no') },
    { value: 'registerId', label: __('Kasa'), options: [...names.registers] },
    { value: 'storeId', label: __('Mağaza'), options: [...names.stores] },
    { value: 'cashierId', label: __('Kasiyer'), options: [...names.cashiers] },
    { value: 'openedAt', label: __('Açılış') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageShifts, { grid })
  return respond.view('pos::shifts/index', {
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      status: shiftBadge(d.status),
      cells: [d.number, labelOf(names.registers, d.registerId), labelOf(names.stores, d.storeId), labelOf(names.cashiers, d.cashierId), moment(d.openedAt), moment(d.closedAt), money(d.salesTotal), money(d.difference)],
    })),
    links: { terminal: canSell ? ctx.url('terminal.index') : '', export: canExport ? ctx.url(`${PREFIX}.export`) : '', show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

async function render(ctx: HttpRequestContext, extra: { failure?: FormFailure; saved?: string }, status?: number): Promise<HttpResponse> {
  const d = await ctx.queries.ask(GetShiftDetail, { id: ctx.params.id! })
  const [names, canClose, canSell, canInvoice, canReceipts] = await Promise.all([
    posNames(ctx),
    ctx.can('pos.shift.close'),
    ctx.can('pos.terminal.sell'),
    ctx.can('finance.invoice.read'),
    ctx.can('pos.receipt.read'),
  ])
  const invoice = (id: string | null, label: string) => (id && canInvoice ? [{ label, href: `/finance/invoices/${id}` }] : [])
  return respond.view(
    'pos::shifts/show',
    {
      record: d,
      title: `${d.registerName} · ${moment(d.openedAt)}`,
      status: shiftBadge(d.status),
      facts: [
        { label: __('Mağaza'), value: d.storeName },
        { label: __('Kasa'), value: d.registerName },
        { label: __('Kasiyer'), value: d.cashierName },
        { label: __('Açılış'), value: moment(d.openedAt) },
        { label: __('Kapanış'), value: moment(d.closedAt) || __('Açık') },
        { label: __('Z raporu no'), value: d.zReportNo || 'Girilmedi' },
        ...(d.note ? [{ label: __('Not'), value: d.note }] : []),
      ],
      sales: [
        { label: __('Fiş sayısı'), value: String(d.receiptCount ?? 0) },
        { label: __('Satış (TL)'), value: money(d.salesTotal) },
        { label: __('İade (TL)'), value: money(d.returnTotal) },
        { label: __('Net kart (TL)'), value: money(d.cardTotal) },
        { label: __('Hediye çeki (TL)'), value: money(d.giftTotal) },
      ],
      cash: [
        { label: __('Açılış tutarı (TL)'), value: money(d.openingCash) },
        { label: __('Net nakit satış (TL)'), value: money(d.cashTotal) },
        { label: __('Beklenen nakit (TL)'), value: money(d.expectedCash) },
        ...(d.countedCash === null ? [] : [{ label: __('Sayılan nakit (TL)'), value: money(d.countedCash) }, { label: __('Fark (TL)'), value: money(d.difference) }]),
        ...(d.approvedById ? [{ label: __('Farkı onaylayan'), value: labelOf(names.cashiers, d.approvedById) || __('Mağaza müdürü') }] : []),
      ],
      moves: d.moves.map((m) => ({ at: moment(m.at), direction: m.direction === 'in' ? __('Giriş') : __('Çıkış'), amount: money(m.amount), reason: m.reason })),
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        terminal: d.status === 'open' && canSell ? ctx.url('terminal.show', { registerId: d.registerId }) : '',
        retry: d.status === 'closing' && canClose ? ctx.url(`${PREFIX}.retry`, { id: d.id }) : '',
        zReport: d.status !== 'open' && canClose ? ctx.url(`${PREFIX}.z-report`, { id: d.id }) : '',
        related: [
          ...(canReceipts ? [{ label: __('Vardiyanın fişleri'), href: `${ctx.url('receipts.index')}?${new URLSearchParams({ qf: 'shift', q: d.number })}` }] : []),
          ...invoice(d.invoiceId, __('Toplu satış faturası')),
          ...invoice(d.returnInvoiceId, __('Toplu iade faturası')),
        ],
      },
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => render(ctx, ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : ctx.query.retried === '1' ? { saved: __('Aktarım yeniden başlatıldı; sonucu birazdan burada görünür.') } : {})

async function act(ctx: HttpRequestContext, flag: string, run: (id: string) => Promise<unknown>): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    await run(id)
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id })}?${flag}=1`)
  } catch (error) {
    return render(ctx, { failure: formFailure(error) }, 422)
  }
}
export const setZReport = (ctx: HttpRequestContext) => act(ctx, 'saved', (shiftId) => ctx.commands.dispatch(SetZReport, { shiftId, zReportNo: str(ctx.body.zReportNo) }))
export const retry = (ctx: HttpRequestContext) => act(ctx, 'retried', (shiftId) => ctx.commands.dispatch(RetryShiftPosting, { shiftId }))
