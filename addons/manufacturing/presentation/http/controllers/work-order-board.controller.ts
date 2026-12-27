/** Üretim · İş emirleri: pano ekranı ve kartın taşınması (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ListWorkOrders,
  ListWorkOrderLinkChoices,
  GetWorkOrder,
  WorkOrderMachine,
  ReleaseWorkOrder,
  StartWorkOrder,
  HoldWorkOrder,
  ResumeWorkOrder,
  CompleteWorkOrder,
  CancelWorkOrder,
  type WorkOrderDto,
} from '../../../contracts/index.ts'
import { formFailure, type FormFailure } from '../form-errors.ts'
import { workOrderViews } from './work-order.controller.ts'

const PREFIX = 'work-orders'
interface Option {
  readonly value: string
  readonly label: string
}
/** Bağlı kaydı görme izni olmayan kullanıcıda etiket boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}
const labelOf = (options: readonly Option[], value: string | null) => options.find((o) => o.value === value)?.label ?? ''
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const num = (v: string) => Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 2 })

export async function board(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, canCreate, canMove, productVariant] = await Promise.all([
    ctx.queries.ask(ListWorkOrders, {}),
    ctx.can('manufacturing.work-order.create'),
    Promise.all(WorkOrderMachine.transitions.map((t) => ctx.can(`manufacturing.work-order.${t.id}`))).then((x) => x.some(Boolean)),
    readable(() => ctx.queries.ask(ListWorkOrderLinkChoices, { source: 'productVariant' })),
  ])
  const rows = all
  const today = localDate(new Date())
  const card = (d: WorkOrderDto) => ({
    id: d.id,
    code: d.number || ' ',
    title: labelOf(productVariant, d.variantId),
    href: ctx.url(`${PREFIX}.show`, { id: d.id }),
    subtitle: __('Planlanan: {qtyPlanned}{sourceNo}', { qtyPlanned: num(d.qtyPlanned), sourceNo: d.sourceNo ? ` · ${d.sourceNo}` : '' }),
    dateLabel: dmy(d.plannedEnd),
    isOverdue: !!d.plannedEnd && d.plannedEnd < today,
  })
  const column = (id: string, title: string, list: readonly WorkOrderDto[]) => ({
    id,
    title,
    items: list.map(card),
  })
  return respond.view('manufacturing::work-orders/board', {
    columns: WorkOrderMachine.states.filter((s) => (['planned', 'released', 'in_progress', 'on_hold'] as string[]).includes(s.id)).map((s) => column(s.id, s.label, rows.filter((d) => d.status === s.id))),
    count: rows.length,
    canCreate,
    views: workOrderViews(ctx, 'board'),
    links: { create: ctx.url(`${PREFIX}.new`), move: canMove ? ctx.url(`${PREFIX}.board`).replace(/board$/, ':id/move') : '' },
  })
}

const refused = (f: FormFailure): HttpResponse =>
  respond.json({ error: { message: f.message, fields: f.fields } }, 422)

/** Sürüklenen kart: reddedilirse kart eski sütununa döner ve neden gösterilir. */
export async function move(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    const record = await ctx.queries.ask(GetWorkOrder, { id: ctx.params.id! })
    // Sütun değiştirmek, iki durum arasındaki düğmeye basmaktır.
    const step = WorkOrderMachine.transitions.find((t) => t.to === ctx.body.status && (t.from as readonly string[]).includes(record.status))
    if (!step) return refused({ message: __('Kayıt bu iki durum arasında doğrudan taşınamaz.'), fields: {} })
    const moved = await ctx.commands.dispatch(TRANSITIONS[step.id], { id: record.id, version: record.version })
    return respond.json({ ok: true, column: moved.status })
  } catch (error) {
    return refused(formFailure(error))
  }
}

const TRANSITIONS = {
  'release': ReleaseWorkOrder,
  'start': StartWorkOrder,
  'hold': HoldWorkOrder,
  'resume': ResumeWorkOrder,
  'complete': CompleteWorkOrder,
  'cancel': CancelWorkOrder,
} as const
