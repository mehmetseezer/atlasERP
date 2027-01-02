/** "Araç ata": kendi aracımız, piyasadan araç ya da hazırlanan bir sefer; seçim listeleri araçların engelini de yazar. */
import { ConflictError, NotFoundError, __, dateText } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetPlanChoices, PlanOrder, type Choice, type OrderDto, type PlanChoicesDto, type PlanOrderInput } from '../contracts/index.ts'
import { latest } from '../domain/readiness.ts'
import { carrierProblem } from './checks.ts'
import { assertLeaf } from './leg-rules.ts'
import { syncDepot } from './depot.ts'
import type { LogisticsDeps } from './deps.ts'
import { carrierVehicle, recalculate } from './flow.ts'
import { orderChanges, toOrder, type OrderRow } from './order.ts'
import { invalid } from './rules.ts'
import { openTripFor } from './trip-open.ts'

const DECIMAL = /^\d{1,13}([.,]\d{1,4})?$/

async function tripOf(deps: LogisticsDeps, ctx: Parameters<typeof openTripFor>[1], order: OrderRow, input: PlanOrderInput): Promise<string> {
  const { t } = deps
  if (input.mode === 'trip') {
    const trip = await t.trips.lockForUpdate({ id: input.tripId! })
    if (!trip) throw invalid('tripId', __('kayıt bulunamadı'))
    if (trip.status !== 'planned' && trip.status !== 'on_road') throw invalid('tripId', __('kapanmış sefere iş eklenmez'))
    return trip.id
  }
  if (input.mode === 'own')
    return (await openTripFor(deps, ctx, order, { source: 'own', vehicleId: input.vehicleId!, ...(input.driverId ? { driverId: input.driverId } : {}) })).id
  if (!(await t.carriers.findOne({ id: input.carrierId! }))) throw invalid('carrierId', __('kayıt bulunamadı'))
  return (
    await openTripFor(deps, ctx, order, {
      source: 'carrier',
      carrierId: input.carrierId!,
      ...(input.purchaseAmount ? { purchaseAmount: input.purchaseAmount } : {}),
      ...(input.plate ? { carrierVehicleId: await carrierVehicle(deps, ctx, input.carrierId!, input.plate) } : {}),
      ...(input.carrierDriverId ? { carrierDriverId: input.carrierDriverId } : {}),
    })
  ).id
}

export function planningCommandHandlers(deps: LogisticsDeps) {
  const { t } = deps
  const plan: CommandHandlerRegistration<PlanOrderInput, OrderDto> = {
    command: PlanOrder,
    access: { permission: 'logistics.order.plan' },
    validate(input) {
      const r = new InputReader(input)
      const pick = { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const mode = (r.text('mode', { required: true, pattern: /^(own|carrier|trip)$/, patternMessage: __('aracı kaydın "Araç ata" düğmesinden seçin') }) ?? '') as PlanOrderInput['mode']
      const tripId = r.text('tripId', { ...pick, required: mode === 'trip' })
      const vehicleId = r.text('vehicleId', { ...pick, required: mode === 'own' })
      const driverId = r.text('driverId', pick)
      const carrierId = r.text('carrierId', { ...pick, required: mode === 'carrier' })
      const purchaseAmount = r.text('purchaseAmount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.')
      const plate = r.text('plate', { max: 20 })
      const carrierDriverId = r.text('carrierDriverId', pick)
      r.done()
      const given = { tripId, vehicleId, driverId, carrierId, purchaseAmount, plate, carrierDriverId }
      return { id, version, mode, ...Object.fromEntries(Object.entries(given).filter(([, v]) => v)) }
    },
    async handle(input, ctx) {
      const before = await t.orders.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
      assertLeaf(before)
      if (before.status !== 'requested') throw new ConflictError(__('Bu işe araç verilmiş ya da iş iptal edilmiş.'))
      const updated_at = ctx.now().toISOString()
      const patch = { trip_id: await tripOf(deps, ctx, before, input), status: 'planned', updated_at }
      const version = await t.orders.updateVersioned({ id: before.id }, input.version, patch)
      const depot = await syncDepot(deps, before.id)
      await recalculate(deps, patch.trip_id)
      await t.offers.update({ order_id: before.id, status: 'open' }, { status: 'rejected', updated_at })
      const { cost, profit } = (await t.orders.findOne({ id: before.id }))!
      const after: OrderRow = { ...before, ...patch, ...depot, cost, profit, version }
      ctx.audit.resource('logistics.order', after.id, orderChanges(before, after))
      return toOrder(after)
    },
  }
  return [plan]
}

export function planningQueryHandlers(deps: LogisticsDeps) {
  const { t, s } = deps
  /** Aracın o günkü durumu: süresi dolan muayene ve sigorta, çakışan sefer */
  async function vehicleNotes(id: string, date: string, busy: ReadonlyMap<string, string>): Promise<string> {
    const notes: string[] = []
    const compliances = (await s.compliances(id)) ?? []
    for (const [type, label] of [['inspection', __('muayenesi')], ['traffic_insurance', __('trafik sigortası')]] as const) {
      const last = latest(compliances.filter((c) => c.type === type))
      if (last?.validTo && last.validTo < date) notes.push(__('{label} {date} tarihinde doluyor', { label, date: dateText(last.validTo) }))
    }
    if (busy.has(id)) notes.push(__('o gün {number} seferinde', { number: busy.get(id)! }))
    return notes.length ? ` (${notes.join(', ')})` : ''
  }
  const choices: QueryHandlerRegistration<{ orderId: string }, PlanChoicesDto> = {
    query: GetPlanChoices,
    access: { permission: 'logistics.order.plan' },
    validate(input) {
      const r = new InputReader(input)
      const orderId = r.text('orderId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { orderId }
    },
    async handle({ orderId }, ctx) {
      const order = await t.orders.findOne({ id: orderId })
      if (!order) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
      const date = order.load_on > localDate(ctx.now()) ? order.load_on : localDate(ctx.now())
      const open = await t.trips.select({ where: { status: { in: ['planned', 'on_road'] } }, orderBy: [['departs_on', 'asc']] })
      const busy = new Map(open.flatMap((x) => (x.vehicle_id && (x.status === 'on_road' || (x.departs_on <= date && (x.returns_on ?? x.departs_on) >= date)) ? [[x.vehicle_id, x.number] as const] : [])))
      const [vehicles, carriers, drivers] = await Promise.all([s.activeVehicles(), t.carriers.find({ active: 1 }, { orderBy: [['name', 'asc']] }), t.carrierDrivers.find({ active: 1 }, { orderBy: [['name', 'asc']] })])
      const names = new Map(carriers.map((c) => [c.id, c.name]))
      const vehicleChoices: Choice[] = []
      for (const v of vehicles) vehicleChoices.push({ value: v.value, label: `${v.label}${await vehicleNotes(v.value, date, busy)}` })
      return {
        // Engeli olmayan araç önce gelir
        vehicles: vehicleChoices.sort((a, b) => Number(a.label.endsWith(')')) - Number(b.label.endsWith(')'))),
        drivers: [...(await s.activeDrivers())],
        carriers: carriers.filter((c) => !carrierProblem(c)).map((c) => ({ value: c.id, label: [c.name, c.licence && c.licence !== 'none' ? c.licence : __('belge bilgisi yok'), c.regions].filter(Boolean).join(' · ') })),
        carrierDrivers: drivers.flatMap((d) => (names.has(d.carrier_id) ? [{ value: d.id, label: `${d.name} · ${names.get(d.carrier_id)}` }] : [])),
        trips: open.map((x) => ({ value: x.id, label: [x.number, x.status === 'on_road' ? __('yolda') : dateText(x.departs_on), x.plate || names.get(x.carrier_id ?? '')].filter(Boolean).join(' · ') })),
      }
    },
  }
  return [choices]
}
