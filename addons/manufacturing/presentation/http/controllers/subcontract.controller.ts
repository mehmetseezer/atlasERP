/** Üretim · Fason: iş emri ekranındaki gönder, teslim al, geri al düğmeleri ve açık fason işler listesi (ADR-0020). */
import { __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListSubcontractJobs, ReceiveFromSubcontractor, SendToSubcontractor, TakeBackFromSubcontractor, type SubcontractJobDto } from '../../../contracts/index.ts'
import { str } from '../form-errors.ts'
import { dmy, mrpNames, num } from '../mrp-view.ts'
import { onWorkOrder } from './shopfloor.controller.ts'

const STAGES: Readonly<Record<SubcontractJobDto['stage'], { text: string; variant: string }>> = translated({
  to_send: { text: 'Gönderilmedi', variant: 'neutral' },
  shipping: { text: 'Sevk bekliyor', variant: 'warning' },
  at_vendor: { text: 'Fasoncuda', variant: 'info' },
})

export const act = onWorkOrder((ctx) => ({
  given: {},
  run() {
    const b = ctx.body
    const input = { id: ctx.params.id!, version: Number(b.version), operationId: str(b.operationId) }
    const action = str(b.action)
    if (action === 'send') return ctx.commands.dispatch(SendToSubcontractor, input)
    if (action === 'take-back') return ctx.commands.dispatch(TakeBackFromSubcontractor, input)
    const qtyScrap = str(b.qtyScrap)
    return ctx.commands.dispatch(ReceiveFromSubcontractor, { ...input, qtyDone: str(b.qtyDone), ...(qtyScrap ? { qtyScrap } : {}), last: str(b.last) === 'true' })
  },
}))

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [jobs, names] = await Promise.all([ctx.queries.ask(ListSubcontractJobs, {}), mrpNames(ctx)])
  return respond.view('manufacturing::subcontract/index', {
    title: __('Fason işler'),
    jobs: jobs.map((j) => ({
      ...j,
      href: ctx.url('work-orders.show', { id: j.workOrderId }),
      product: names.product(j.variantId),
      planned: num(j.qtyPlanned),
      done: num(j.qtyDone),
      scrap: num(j.qtyScrap),
      badge: STAGES[j.stage],
      sent: j.sentAt ? dmy(j.sentAt) : '',
      due: j.dueBack ? dmy(j.dueBack) : '',
    })),
  })
}
