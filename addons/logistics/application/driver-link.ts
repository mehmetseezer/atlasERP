/**
 * Şoför bağlantısı (ADR-0042 altyapısı): oturumu olmayan şoför ya da nakliyeci, seferin adresinden aracını bildirir,
 * yola çıktığını ve teslim ettiğini yazar. Satış ve alış tutarı ile müşterinin adı bu sayfaya çıkmaz.
 */
import { AuthorizationError, ConflictError, NotFoundError, __, dateText, numberLocale, sourceText } from '@atlas/kernel'
import { ID, InputReader, localDate, maskSecret, type CommandBus, type CommandHandlerRegistration, type HandlerContext, type QueryBus, type QueryHandlerRegistration } from '@atlas/sdk'
import { CreateCarrierDriver, DeliverOrder, DeliverStop, DepartTrip, GetDriverPage, GetTrip, LoadOrder, RenewTripLink, ReportFromDriver, UpdateCarrierDriver, type DriverPageDto, type DriverReport, type OrderStatus, type TripDetailDto, type TripStatus } from '../contracts/index.ts'
import { syncTripDepot } from './depot.ts'
import type { LogisticsDeps } from './deps.ts'
import { stopsOf } from './leg-rules.ts'
import { routeOf } from './route.ts'
import { carrierVehicle, TRIP } from './flow.ts'
import { positionPatch } from './position.ts'
import type { TripRow } from './trip.ts'

const isOpen = (trip: TripRow) => trip.status === 'planned' || trip.status === 'on_road'

/** Seferin ve taşıdığı işlerin sorumlularına */
async function tell({ t }: LogisticsDeps, ctx: HandlerContext, trip: TripRow, title: string, body: string): Promise<void> {
  const owners = (await t.orders.find({ trip_id: trip.id })).map((o) => o.owner_id)
  await ctx.notifications.notify([...new Set([trip.manager_id, ...owners])], {
    kind: 'logistics.driver-report',
    title,
    body,
    link: `/logistics/trips/${trip.id}`,
    resource: { type: TRIP, id: trip.id },
  })
}

/** Kayıtlı şoför telefonundan ya da adından bulunur; yoksa nakliyecinin şoförü olarak açılır. */
async function carrierDriver({ t }: LogisticsDeps, commands: CommandBus, carrierId: string, input: DriverReport): Promise<string> {
  const name = input.driverName!
  const same = (a: string, b: string) => a.toLocaleLowerCase('tr') === b.toLocaleLowerCase('tr')
  const found = (await t.carrierDrivers.find({ carrier_id: carrierId })).find((d) => same(d.name, name))
  const given = { ...(input.driverPhone ? { phone: input.driverPhone } : {}), ...(input.nationalId ? { nationalId: input.nationalId } : {}) }
  if (!found) return (await commands.dispatch(CreateCarrierDriver, { name, carrierId, active: true, ...given })).id
  if (Object.keys(given).length)
    await commands.dispatch(UpdateCarrierDriver, {
      id: found.id,
      version: found.version,
      name: found.name,
      carrierId,
      phone: found.phone,
      ...(found.licence_class ? { licenceClass: found.licence_class as 'CE' } : {}),
      active: found.active === 1,
      notes: found.notes,
      // Maskeli değer geri gönderilince saklı TCKN korunur.
      ...(input.nationalId ? {} : found.national_id ? { nationalId: maskSecret(found.national_id, 'tckn') } : {}),
      ...given,
    })
  return found.id
}

export function driverLinkCommandHandlers(deps: LogisticsDeps, commands: () => CommandBus, queries: () => QueryBus) {
  const { t } = deps
  const report: CommandHandlerRegistration<DriverReport, void> = {
    command: ReportFromDriver,
    access: { permission: 'logistics.trip.update' },
    validate(input) {
      const r = new InputReader(input)
      const tripId = r.text('tripId', { required: true, pattern: ID }) ?? ''
      const action = (r.text('action', { required: true, pattern: /^(details|depart|load|stop|deliver|problem|position)$/ }) ?? '') as DriverReport['action']
      const orderId = r.text('orderId', { required: action === 'deliver' || action === 'load' || action === 'stop', pattern: ID })
      const stop = r.int('stop', { required: action === 'stop', min: 0 })
      const result = r.text('result', { pattern: /^(ok|short|damaged|rejected)$/, patternMessage: __('listeden bir değer seçin') })
      const deliveredTo = r.text('deliveredTo', { required: action === 'deliver', max: 200 })
      const plate = r.text('plate', { required: action === 'details', max: 20 })
      const trailerPlate = r.text('trailerPlate', { max: 20 })
      const driverName = r.text('driverName', { required: action === 'details', max: 200 })
      const driverPhone = r.text('driverPhone', { max: 40 })
      const nationalId = r.text('nationalId', { pattern: /^\d{11}$/, patternMessage: __('11 haneli TCKN yazın') })
      const note = r.text('note', { required: action === 'problem' || (!!result && result !== 'ok'), max: 500 })
      const degrees = { required: action === 'position', pattern: /^-?\d{1,3}(\.\d{1,10})?$/, patternMessage: __('geçerli bir konum değil') }
      const lat = r.text('lat', degrees)
      const lng = r.text('lng', degrees)
      r.done()
      const given = { lat, lng, orderId, result, deliveredTo, plate, trailerPlate, driverName, driverPhone, nationalId, note }
      return { tripId, action, ...(stop === undefined ? {} : { stop }), ...Object.fromEntries(Object.entries(given).filter(([, v]) => v)) }
    },
    async handle(input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca şoför bağlantısından yapılır.'))
      const trip = await t.trips.lockForUpdate({ id: input.tripId })
      if (!trip) throw new NotFoundError(__('Sefer bulunamadı.'))
      if (!isOpen(trip)) throw new ConflictError(__('Sefer kapanmış; bildirim yapılamaz.'))
      const where = trip.plate ? `${trip.number} · ${trip.plate}` : trip.number

      if (input.action === 'details') {
        if (trip.source !== 'carrier' || trip.status !== 'planned') throw new ConflictError(__('Araç bilgisi artık değiştirilemez; firmayı arayın.'))
        const vehicleId = await carrierVehicle(deps, ctx, trip.carrier_id!, input.plate!, input.trailerPlate)
        const driverId = await carrierDriver(deps, commands(), trip.carrier_id!, input)
        const plate = (await t.carrierVehicles.findOne({ id: vehicleId }))!.plate
        await t.trips.updateVersioned({ id: trip.id }, trip.version, { carrier_vehicle_id: vehicleId, carrier_driver_id: driverId, plate, updated_at: ctx.now().toISOString() })
        await syncTripDepot(deps, trip.id)
        await tell(deps, ctx, trip, sourceText('Nakliyeci aracını bildirdi'), `${trip.number} · ${plate} · ${input.driverName!}`)
      }
      if (input.action === 'depart') {
        await commands().dispatch(DepartTrip, { id: trip.id, version: trip.version })
        await tell(deps, ctx, trip, sourceText('Araç yola çıktı'), where)
      }
      const order = input.orderId ? await t.orders.findOne({ id: input.orderId }) : undefined
      if (input.orderId && order?.trip_id !== trip.id) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
      if (input.action === 'load' && order) {
        if (trip.status !== 'on_road') throw new ConflictError(__('Önce yola çıktığınızı bildirin.'))
        await commands().dispatch(LoadOrder, { id: order.id, version: order.version })
        await tell(deps, ctx, trip, sourceText('Yük alındı'), `${order.number} · ${order.load_place}`)
      }
      if (input.action === 'stop' && order) {
        const place = stopsOf(order)[input.stop!]?.place ?? ''
        await commands().dispatch(DeliverStop, { id: order.id, version: order.version, index: input.stop!, result: input.result ?? 'ok', ...(input.deliveredTo ? { deliveredTo: input.deliveredTo } : {}), ...(input.note ? { note: input.note } : {}) })
        await tell(deps, ctx, trip, sourceText('Durak tamamlandı'), `${order.number} · ${place}`)
      }
      if (input.action === 'deliver' && order) {
        await commands().dispatch(DeliverOrder, { id: order.id, version: order.version, deliveredOn: localDate(ctx.now()), deliveredTo: input.deliveredTo!, ...(input.result ? { deliveryResult: input.result } : {}), ...(input.note ? { deliveryNote: input.note } : {}) })
        await tell(deps, ctx, trip, sourceText('Yük teslim edildi'), sourceText('{number} · {place} · Teslim alan: {name}', { number: order.number, place: order.unload_place, name: input.deliveredTo! }))
      }
      if (input.action === 'position') {
        const now = ctx.now().toISOString()
        await t.trips.update({ id: trip.id }, { ...positionPatch(trip, input.lat!, input.lng!, now), updated_at: now })
      }
      if (input.action === 'problem') await tell(deps, ctx, trip, sourceText('Şoför sorun bildirdi'), `${where}: ${input.note!}`)
      ctx.audit.resource(TRIP, trip.id)
    },
  }
  const renew: CommandHandlerRegistration<{ id: string }, TripDetailDto> = {
    command: RenewTripLink,
    access: { permission: 'logistics.trip.update' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      const trip = await t.trips.lockForUpdate({ id })
      if (!trip) throw new NotFoundError(__('Sefer bulunamadı.'))
      if (!isOpen(trip)) throw new ConflictError(__('Kapanmış seferin bağlantısı açılmaz.'))
      await t.trips.updateVersioned({ id }, trip.version, { token: await ctx.publicLinks.issue(TRIP, id), updated_at: ctx.now().toISOString() })
      ctx.audit.resource(TRIP, id)
      return queries().ask(GetTrip, { id })
    },
  }
  return [report, renew]
}

export function driverLinkQueryHandlers({ t, s }: LogisticsDeps) {
  const page: QueryHandlerRegistration<{ id: string }, DriverPageDto> = {
    query: GetDriverPage,
    access: { permission: 'logistics.trip.read' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }) {
      const trip = await t.trips.findOne({ id })
      if (!trip) throw new NotFoundError(__('Sayfa bulunamadı.'))
      const driver = trip.carrier_driver_id ? await t.carrierDrivers.findOne({ id: trip.carrier_driver_id }) : trip.driver_id ? await s.driver(trip.driver_id) : undefined
      const orders = await t.orders.find({ trip_id: id }, { orderBy: [['load_on', 'asc'], ['number', 'asc']] })
      const join = (...parts: Array<string | null>) => parts.filter(Boolean).join(', ')
      return {
        id,
        number: trip.number,
        status: trip.status as TripStatus,
        external: trip.source === 'carrier',
        plate: trip.plate,
        driverName: driver?.name ?? '',
        departsOn: dateText(trip.departs_on),
        positionAt: trip.position_at,
        route: routeOf(orders),
        orders: orders.map((o) => ({
          id: o.id,
          number: o.number,
          status: o.status as OrderStatus,
          load: join(o.load_address, o.load_place),
          loadAt: join(dateText(o.load_on), o.load_time),
          loadContact: o.load_contact,
          unload: join(o.unload_address, o.unload_place),
          unloadAt: join(o.unload_on && dateText(o.unload_on), o.unload_time),
          receiver: o.receiver,
          receiverPhone: o.receiver_phone,
          cargo: join(o.cargo, o.weight_kg && `${Number(o.weight_kg).toLocaleString(numberLocale())} kg`, o.pallets ? __('{pallets} palet ya da kap', { pallets: o.pallets }) : ''),
          stops: stopsOf(o).map((x) => ({ kind: x.kind, place: x.place, done: !!x.result })),
        })),
      }
    },
  }
  return [page]
}
