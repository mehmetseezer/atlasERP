/** Nakliye · Taşıma işleri: pano ekranı ve kartın taşınması (üreten: atlas make:entity). */
import { __, numberLocale } from '@atlas/kernel'
import { respond, sumDecimals, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ListOrders,
  GetOrder,
  OrderMachine,
  ReleaseOrder,
  LoadOrder,
  DeliverOrder,
  InvoiceOrder,
  UninvoiceOrder,
  CancelOrder,
  type OrderDto,
} from '../../../contracts/index.ts'
import { formFailure, type FormFailure } from '../form-errors.ts'
import { orderViews } from './order.controller.ts'

const PREFIX = 'orders'
const num = (v: string, digits = 0) => Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 2 })

export async function board(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, canCreate, canMove] = await Promise.all([
    ctx.queries.ask(ListOrders, {}),
    ctx.can('logistics.order.create'),
    Promise.all(OrderMachine.transitions.map((t) => ctx.can(`logistics.order.${t.id}`))).then((x) => x.some(Boolean)),
  ])
  // Araç ve teslim ayaklarda yürür, fatura ana işte: her parça panoda bir kez görünür.
  const rows = all.filter((d) => (d.parentId ? d.status !== 'delivered' && d.status !== 'cancelled' : !d.hasLegs || ['delivered', 'invoiced', 'cancelled'].includes(d.status)))
  const card = (d: OrderDto) => ({
    id: d.id,
    code: d.number || ' ',
    title: d.cargo,
    href: ctx.url(`${PREFIX}.show`, { id: d.id }),
    amount: d.saleAmount ?? '0',
    amountLabel: d.saleAmount === null ? '' : num(String(d.saleAmount), 2),
    hideFooter: true,
  })
  const column = (id: string, title: string, list: readonly OrderDto[]) => ({
    id,
    title,
    items: list.map(card),
    totalLabel: num(sumDecimals(list.map((d) => d.saleAmount)), 2),
    digits: 2,
  })
  return respond.view('logistics::orders/board', {
    columns: OrderMachine.states.map((s) => column(s.id, s.label, rows.filter((d) => d.status === s.id))),
    count: rows.length,
    canCreate,
    views: orderViews(ctx, 'board'),
    links: { create: ctx.url(`${PREFIX}.new`), move: canMove ? ctx.url(`${PREFIX}.board`).replace(/board$/, ':id/move') : '' },
  })
}

const refused = (f: FormFailure): HttpResponse =>
  respond.json({ error: { message: f.message, fields: f.fields } }, 422)

/** Sürüklenen kart: reddedilirse kart eski sütununa döner ve neden gösterilir. */
export async function move(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    const record = await ctx.queries.ask(GetOrder, { id: ctx.params.id! })
    // Sütun değiştirmek, iki durum arasındaki düğmeye basmaktır.
    const step = OrderMachine.transitions.find((t) => t.to === ctx.body.status && (t.from as readonly string[]).includes(record.status))
    if (!step) return refused({ message: __('Kayıt bu iki durum arasında doğrudan taşınamaz.'), fields: {} })
    if (step.id === 'plan' || step.id === 'deliver' || step.id === 'cancel') return refused({ message: __('"{label}" bilgi ister; kaydı açıp düğmeyi kullanın.', { label: step.label }), fields: {} })
    const moved = await ctx.commands.dispatch(TRANSITIONS[step.id], { id: record.id, version: record.version })
    return respond.json({ ok: true, column: moved.status })
  } catch (error) {
    return refused(formFailure(error))
  }
}

const TRANSITIONS: Readonly<Record<Exclude<(typeof OrderMachine.transitions)[number]['id'], 'plan'>, CommandDefinition<{ readonly id: string; readonly version: number }, OrderDto>>> = {
  'release': ReleaseOrder,
  'load': LoadOrder,
  'deliver': DeliverOrder,
  'invoice': InvoiceOrder,
  'uninvoice': UninvoiceOrder,
  'cancel': CancelOrder,
}
