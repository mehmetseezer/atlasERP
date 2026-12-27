/** Bakım iş emri ekranının uygulama bölümleri: kontrol listesi, parçalar, işçilik. */
import { __, translated } from '@atlas/kernel'
import { localDate, type HttpRequestContext } from '@atlas/sdk'
import { GetWorkOrderExecution, type WorkOrderCheckDto, type WorkOrderDto } from '../../../contracts/index.ts'
import { duration, money, outsideOptions, qty } from '../outside.ts'

const RESULTS = translated({ open: { text: 'Cevaplanmadı', variant: 'neutral' }, ok: { text: 'Uygun', variant: 'success' }, failed: { text: 'Uygun değil', variant: 'danger' } } as const)
const dmy = (iso: string) => iso.split('-').reverse().join('.')
const limits = (c: WorkOrderCheckDto) => {
  if (c.minValue === null && c.maxValue === null) return c.unit
  const range = c.minValue === null ? __('en çok {maxValue}', { maxValue: qty(c.maxValue!) }) : c.maxValue === null ? `en az ${qty(c.minValue)}` : `${qty(c.minValue)} - ${qty(c.maxValue)}`
  return [range, c.unit].filter(Boolean).join(' ')
}

export async function executionView(ctx: HttpRequestContext, record: WorkOrderDto) {
  const [data, canExecute, canCreate, products, warehouses] = await Promise.all([
    ctx.queries.ask(GetWorkOrderExecution, { id: record.id }),
    ctx.can('maintenance.work-order.execute'),
    ctx.can('maintenance.work-order.create'),
    outsideOptions(ctx, 'product'),
    outsideOptions(ctx, 'warehouse'),
  ])
  const running = record.status === 'in_progress' || record.status === 'waiting_parts'
  const planning = record.status === 'draft' || record.status === 'scheduled'
  const url = (name: string) => ctx.url(`work-orders.${name}`, { id: record.id })
  const open = data.checks.filter((c) => c.mandatory && c.result === 'open').length
  return {
    working: canExecute && running,
    canAddPart: canExecute && (running || planning),
    planning,
    me: ctx.userId ?? '',
    today: localDate(new Date()),
    products,
    warehouses: warehouses ?? [],
    checks: data.checks.map((c) => ({ ...c, limits: limits(c), badge: RESULTS[c.result], answerText: c.kind === 'yes_no' ? '' : c.kind === 'measure' && c.answer ? `${qty(c.answer)} ${c.unit}`.trim() : c.answer })),
    checksOpen: open,
    failed: data.checks.filter((c) => c.result === 'failed').length,
    canFollowUp: canCreate && !data.followUp && !planning && record.status !== 'cancelled',
    followUp: data.followUp && { number: data.followUp.number, href: ctx.url('work-orders.show', { id: data.followUp.id }) },
    parts: data.parts.map((p) => {
      const rest = Number(p.plannedQty) - Number(p.issuedQty)
      const used = Number(p.issuedQty) > 0
      return { ...p, planned: qty(p.plannedQty), issued: qty(p.issuedQty), used, rest: rest > 0 ? String(rest) : '', cost: used ? money(p.value) : '' }
    }),
    labor: data.labor.map((l) => ({ id: l.id, person: l.userName, date: dmy(l.workedOn), time: duration(l.minutes), cost: money(l.cost), note: l.note })),
    links: { checks: url('checks'), parts: url('parts'), labor: url('labor'), followUp: url('follow-up') },
  }
}
