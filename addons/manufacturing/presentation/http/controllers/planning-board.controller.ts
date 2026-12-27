/** Üretim · Planlama tahtası: iş merkezi × gün; kart sürüklenerek ya da formdan planlanır (ADR-0018). */
import { AuthorizationError, __, translated, dateLocale, numberLocale } from '@atlas/kernel'
import { respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetPlanningBoard, ListWorkOrderLinkChoices, ScheduleOperation, WorkcenterMachine, type PlannedOperationDto } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const RANGES = [7, 14, 28] as const
const WARNINGS = translated({ late: 'Termini geçiyor', stopped: 'İş merkezi çalışmıyor', pushed: 'Sabit gün ötelendi', missing: 'Malzeme eksik' } as const)
const hours = (minutes: string) => (Number(minutes) / 60).toLocaleString(numberLocale(), { maximumFractionDigits: 1 })
const dayLabel = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', weekday: 'short', timeZone: 'UTC' })
const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
const itemId = (o: PlannedOperationDto) => `${o.workOrderId}:${o.sequence}:${o.version}`

async function productNames(ctx: HttpRequestContext): Promise<ReadonlyMap<string, string>> {
  try {
    return new Map((await ctx.queries.ask(ListWorkOrderLinkChoices, { source: 'productVariant' })).map((o) => [o.value, o.label]))
  } catch (error) {
    if (error instanceof AuthorizationError) return new Map()
    throw error
  }
}

/** Görünen aralık adreste taşınır; geçersiz değer yok sayılır. */
function range(ctx: HttpRequestContext) {
  const from = str(ctx.query.from)
  const days = RANGES.find((d) => String(d) === ctx.query.days) ?? 14
  return { ...(DATE.test(from) && !Number.isNaN(Date.parse(from)) ? { from } : {}), days }
}

async function render(ctx: HttpRequestContext, failure?: FormFailure, given?: { startDate: string; workcenterId: string }): Promise<HttpResponse> {
  const view = range(ctx)
  const [board, names, canSchedule] = await Promise.all([ctx.queries.ask(GetPlanningBoard, view), productNames(ctx), ctx.can('manufacturing.work-order.schedule')])
  const first = board.days[0]!
  const href = (query: Record<string, string | number>) => `${ctx.url('planning-board.show')}?${new URLSearchParams(Object.entries({ from: first, days: view.days, ...query }).map(([k, v]): [string, string] => [k, String(v)]))}`
  const [order, sequence] = str(ctx.query.plan).split(':')
  const selected = canSchedule ? board.operations.find((o) => o.movable && o.workOrderId === order && String(o.sequence) === sequence) : undefined
  const center = (id: string) => board.workcenters.find((w) => w.id === id)

  return respond.view(
    'manufacturing::planning-board/show',
    {
      days: board.days.map((date) => ({ date, label: dayLabel(date), isToday: date === board.today })),
      rows: board.workcenters.map((w) => ({
        id: w.id,
        label: w.name,
        meta: w.subcontract ? __('Fason') : w.code,
        ...(w.status === 'active' ? {} : { badge: { text: WorkcenterMachine.states.find((s) => s.id === w.status)?.label ?? w.status, variant: stateTone(WorkcenterMachine, w.status) } }),
        cells: w.days.map((d) => {
          const [load, capacity] = [Number(d.load), Number(d.capacity)]
          return {
            date: d.date,
            load: w.subcontract || (!capacity && !load) ? '' : `${hours(d.load)} / ${hours(d.capacity)} sa`,
            level: w.subcontract ? '' : d.over ? 'over' : !capacity ? 'off' : load > capacity * 0.85 ? 'busy' : '',
            items: board.operations.flatMap((o) => {
              const slot = o.workcenterId === w.id ? o.days.findIndex((x) => x.date === d.date) : -1
              if (slot < 0) return []
              return [
                {
                  id: itemId(o),
                  title: o.number,
                  subtitle: [`${o.sequence} ${o.name}`, names.get(o.variantId)].filter(Boolean).join(' · '),
                  href: ctx.url('work-orders.show', { id: o.workOrderId }),
                  ...(o.movable ? { editHref: `${href({ plan: `${o.workOrderId}:${o.sequence}` })}#plan` } : {}),
                  movable: o.movable,
                  pinned: o.pinned,
                  continued: slot > 0,
                  warnings: o.warnings.map((x) => WARNINGS[x]),
                },
              ]
            }),
          }
        }),
      })),
      undated: board.undated.map((o) => ({ number: o.number, product: names.get(o.variantId) ?? '', href: ctx.url('work-orders.show', { id: o.id }) })),
      holidaysKnown: board.holidaysKnown,
      failure,
      saved: ctx.query.saved === '1' ? __('Plan kaydedildi.') : '',
      plan: selected && {
        title: `${selected.number}: ${selected.sequence} ${selected.name}`,
        item: itemId(selected),
        startDate: given?.startDate ?? selected.days[0]!.date,
        workcenterId: given?.workcenterId ?? selected.workcenterId,
        pinned: selected.pinned,
        action: `${ctx.url('planning-board.plan')}?${new URLSearchParams({ from: first, days: String(view.days), plan: `${selected.workOrderId}:${selected.sequence}` })}`,
        workcenters: board.workcenters
          .filter((w) => w.subcontract === center(selected.workcenterId)?.subcontract && (w.status !== 'closed' || w.id === selected.workcenterId))
          .map((w) => ({ value: w.id, label: `${w.code} ${w.name}` })),
      },
      links: {
        move: canSchedule ? ctx.url('planning-board.move') : '',
        previous: href({ from: shift(first, -view.days) }),
        next: href({ from: shift(first, view.days) }),
        today: href({ from: board.today }),
        close: href({}),
        ranges: RANGES.map((d) => ({ text: __('{value} hafta', { value: d / 7 }), href: href({ days: d }), active: d === view.days })),
      },
    },
    failure ? 422 : 200
  )
}

export const show = (ctx: HttpRequestContext) => render(ctx)

/** Kart kimliği: iş emri, operasyon sırası ve panonun okunduğu andaki sürüm */
function schedule(ctx: HttpRequestContext, item: string, startDate: string, workcenterId: string) {
  const [workOrderId = '', sequence, version] = item.split(':')
  return ctx.commands.dispatch(ScheduleOperation, {
    workOrderId,
    sequence: Number(sequence),
    version: Number(version),
    ...(startDate ? { startDate } : {}),
    ...(workcenterId ? { workcenterId } : {}),
  })
}

/** Sürüklenen kart */
export async function move(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await schedule(ctx, str(ctx.body.item), str(ctx.body.date), str(ctx.body.row))
    return respond.json({ ok: true })
  } catch (error) {
    const f = formFailure(error)
    return respond.json({ error: { message: f.message, fields: f.fields } }, 422)
  }
}

/** Sürüklemeden planlama; "Sabit günü kaldır" düğmesi günü boş gönderir. */
export async function plan(ctx: HttpRequestContext): Promise<HttpResponse> {
  const given = { startDate: str(ctx.body.startDate), workcenterId: str(ctx.body.workcenterId) }
  try {
    await schedule(ctx, str(ctx.body.item), ctx.body.action === 'unpin' ? '' : given.startDate, given.workcenterId)
    const view = range(ctx)
    return respond.redirect(`${ctx.url('planning-board.show')}?${new URLSearchParams({ ...(view.from ? { from: view.from } : {}), days: String(view.days), saved: '1' })}`)
  } catch (error) {
    return render(ctx, formFailure(error), given)
  }
}
