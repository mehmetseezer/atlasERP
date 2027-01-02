/** "Araç ata": kendi aracımız, piyasadan araç ya da hazırlanan bir sefer; seçim listeleri araçların engelini de yazar. */
import { ConflictError, NotFoundError, __, amountText, dateText } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetPlanChoices, PlanOrder, type Choice, type OrderDto, type PlanChoicesDto, type PlanOrderInput } from '../contracts/index.ts'
import { overlaps } from '../domain/load.ts'
import { latest } from '../domain/readiness.ts'
import { carrierProblem } from './checks.ts'
import { assertLeaf } from './leg-rules.ts'
import { syncDepot } from './depot.ts'
import type { LogisticsDeps } from './deps.ts'
import { carrierVehicle, recalculate } from './flow.ts'
import { orderChanges, toOrder, type OrderRow } from './order.ts'
import { invalid } from './rules.ts'
import { carrierScores } from './scorecard.ts'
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
  async function vehicleNotes(id: string, date: string, busy: ReadonlyMap<string, string>, weight: number): Promise<string> {
    const notes: string[] = []
    const capacity = (await s.vehicle(id))?.capacityKg
    if (capacity && weight > capacity) notes.push(__('kapasitesi {capacity} kg', { capacity: amountText(String(capacity), { min: 0 }) }))
    const compliances = (await s.compliances(id)) ?? []
    for (const [type, label] of [['inspection', __('muayenesi')], ['traffic_insurance', __('trafik sigortası')]] as const) {
      const last = latest(compliances.filter((c) => c.type === type))
      if (last?.validTo && last.validTo < date) notes.push(__('{label} {date} tarihinde doluyor', { label, date: dateText(last.validTo) }))
    }
    if (busy.has(id)) notes.push(__('o günlerde {number} seferinde', { number: busy.get(id)! }))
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
      const wanted = { status: 'planned', departsOn: date, returnsOn: order.unload_on && order.unload_on > date ? order.unload_on : date }
      const clashing = open.filter((x) => overlaps({ status: x.status, departsOn: x.departs_on, returnsOn: x.returns_on }, wanted, localDate(ctx.now())))
      const busyOn = (column: 'vehicle_id' | 'driver_id' | 'carrier_driver_id') => new Map(clashing.flatMap((x) => (x[column] ? [[x[column], x.number] as const] : [])))
      const [busy, busyDrivers, busyOutside] = [busyOn('vehicle_id'), busyOn('driver_id'), busyOn('carrier_driver_id')]
      const taken = (id: string, map: ReadonlyMap<string, string>) => (map.has(id) ? ` (${__('o günlerde {number} seferinde', { number: map.get(id)! })})` : '')
      const scores = new Map((await carrierScores(deps)).map((x) => [x.carrierId, x]))
      const record = (id: string) => {
        const x = scores.get(id)
        return x ? [__('{count} sefer', { count: x.trips }), x.onTimePercent === null ? '' : __('zamanında %{percent}', { percent: x.onTimePercent }), x.problems ? __('{count} sorunlu teslim', { count: x.problems }) : ''].filter(Boolean).join(', ') : ''
      }
      const [vehicles, carriers, drivers] = await Promise.all([s.activeVehicles(), t.carriers.find({ active: 1 }, { orderBy: [['name', 'asc']] }), t.carrierDrivers.find({ active: 1 }, { orderBy: [['name', 'asc']] })])
      const names = new Map(carriers.map((c) => [c.id, c.name]))
      const vehicleChoices: Choice[] = []
      for (const v of vehicles) vehicleChoices.push({ value: v.value, label: `${v.label}${await vehicleNotes(v.value, date, busy, Number(order.weight_kg ?? 0))}` })
      return {
        // Engeli olmayan araç önce gelir
        vehicles: vehicleChoices.sort((a, b) => Number(a.label.endsWith(')')) - Number(b.label.endsWith(')'))),
        drivers: (await s.activeDrivers()).map((d) => ({ value: d.value, label: `${d.label}${taken(d.value, busyDrivers)}` })),
        carriers: carriers.filter((c) => !carrierProblem(c)).map((c) => ({ value: c.id, label: [c.name, c.licence && c.licence !== 'none' ? c.licence : __('belge bilgisi yok'), c.regions, record(c.id)].filter(Boolean).join(' · ') })),
        carrierDrivers: drivers.flatMap((d) => (names.has(d.carrier_id) ? [{ value: d.id, label: `${d.name} · ${names.get(d.carrier_id)}${taken(d.id, busyOutside)}` }] : [])),
        trips: open.map((x) => ({ value: x.id, label: [x.number, x.status === 'on_road' ? __('yolda') : dateText(x.departs_on), x.plate || names.get(x.carrier_id ?? '')].filter(Boolean).join(' · ') })),
      }
    },
  }
  return [choices]
}
