/** Bakım · Bakım iş emirleri: pano ekranı ve kartın taşınması (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, respond, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ListWorkOrders,
  ListEquipmentList,
  ListWorkOrderLinkChoices,
  GetWorkOrder,
  WorkOrderMachine,
  ScheduleWorkOrder,
  StartWorkOrder,
  WaitWorkOrder,
  ResumeWorkOrder,
  CompleteWorkOrder,
  VerifyWorkOrder,
  CancelWorkOrder,
  WorkOrderPriorityOptions,
  type WorkOrderDto,
} from '../../../contracts/index.ts'
import { formFailure, type FormFailure } from '../form-errors.ts'
import { workOrderMine, workOrderViews } from './work-order.controller.ts'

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
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const initials = (name: string) => name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]!.toLocaleUpperCase('tr-TR')).join('')

export async function board(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, canCreate, canMove, equipment, baseUser] = await Promise.all([
    ctx.queries.ask(ListWorkOrders, {}),
    ctx.can('maintenance.work-order.create'),
    Promise.all(WorkOrderMachine.transitions.map((t) => ctx.can(`maintenance.work-order.${t.id}`))).then((x) => x.some(Boolean)),
    readable(async () => (await ctx.queries.ask(ListEquipmentList, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))),
    readable(() => ctx.queries.ask(ListWorkOrderLinkChoices, { source: 'baseUser' })),
  ])
  const rows = workOrderMine(ctx, all)
  const today = localDate(new Date())
  const card = (d: WorkOrderDto) => ({
    id: d.id,
    code: d.number || ' ',
    title: d.subject,
    href: ctx.url(`${PREFIX}.show`, { id: d.id }),
    subtitle: [labelOf(equipment, d.equipmentId), labelOf(WorkOrderPriorityOptions, d.priority)].filter(Boolean).join(' · '),
    ownerName: labelOf(baseUser, d.technicianId),
    initials: initials(labelOf(baseUser, d.technicianId)),
    dateLabel: dmy(d.plannedStart),
    isOverdue: !!d.plannedStart && d.plannedStart < today,
  })
  const column = (id: string, title: string, list: readonly WorkOrderDto[]) => ({
    id,
    title,
    items: list.map(card),
  })
  return respond.view('maintenance::work-orders/board', {
    columns: WorkOrderMachine.states.filter((s) => (['draft', 'scheduled', 'in_progress', 'waiting_parts', 'done'] as string[]).includes(s.id)).map((s) => column(s.id, s.label, rows.filter((d) => d.status === s.id))),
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
    if (['complete'].includes(step.id)) return refused({ message: __('"{label}" bilgi ister; kaydı açıp düğmeyi kullanın.', { label: step.label }), fields: {} })
    const moved = await ctx.commands.dispatch(TRANSITIONS[step.id], { id: record.id, version: record.version })
    return respond.json({ ok: true, column: moved.status })
  } catch (error) {
    return refused(formFailure(error))
  }
}

const TRANSITIONS: Readonly<Record<(typeof WorkOrderMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, WorkOrderDto>>> = {
  'schedule': ScheduleWorkOrder,
  'start': StartWorkOrder,
  'wait': WaitWorkOrder,
  'resume': ResumeWorkOrder,
  'complete': CompleteWorkOrder,
  'verify': VerifyWorkOrder,
  'cancel': CancelWorkOrder,
}
