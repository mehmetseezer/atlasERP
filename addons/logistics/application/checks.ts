/** Seferin araç, şoför ve nakliyeci bilgileri tam mı; belgelerin süresi geçmiş mi? */
import { NotFoundError, __, amountText } from '@atlas/kernel'
import { ID, InputReader, localDate, type QueryHandlerRegistration } from '@atlas/sdk'
import { CarrierVehicleOwnershipOptions, DocumentTypeOptions, GetTripChecks, type DocumentType, type TripCheckDto } from '../contracts/index.ts'
import { CARRIES_OWN_GOODS_ONLY, documentCheck, infoCheck, latest, type Check } from '../domain/readiness.ts'
import { overlaps, peakWeight } from '../domain/load.ts'
import type { LogisticsDeps } from './deps.ts'
import type { DocumentRow } from './document.ts'
import type { OrderRow } from './order.ts'
import type { TripRow } from './trip.ts'

type OwnerColumn = 'carrier_id' | 'carrier_vehicle_id' | 'carrier_driver_id' | 'vehicle_id' | 'driver_id'
const typeLabel = (type: DocumentType) => DocumentTypeOptions.find((o) => o.value === type)!.label

const spanOf = (x: TripRow) => ({ status: x.status, departsOn: x.departs_on, returnsOn: x.returns_on })
const kilos = (n: number) => `${amountText(String(Math.round(n)), { min: 0 })} kg`

/** Aynı günlerde başka seferde olan araç ve şoför */
async function busyChecks({ t }: LogisticsDeps, trip: TripRow, today: string): Promise<Check[]> {
  if (trip.status !== 'planned' && trip.status !== 'on_road') return []
  const open = (await t.trips.select({ where: { status: { in: ['planned', 'on_road'] } }, orderBy: [['departs_on', 'asc']] })).filter((x) => x.id !== trip.id && overlaps(spanOf(x), spanOf(trip), today))
  const checks: Check[] = []
  for (const [label, columns] of [[__('Aracın başka seferi'), ['vehicle_id', 'carrier_vehicle_id']], [__('Şoförün başka seferi'), ['driver_id', 'carrier_driver_id']]] as const) {
    const other = open.find((x) => columns.some((c) => trip[c] && x[c] === trip[c]))
    if (other) checks.push({ label, state: 'warn', detail: __('Aynı günlerde {number} seferinde', { number: other.number }) })
  }
  return checks
}

/** Yükün aracın kapasitesine sığıp sığmadığı; kapasite yazılmamışsa denetlenmez */
async function loadChecks({ t, s }: LogisticsDeps, trip: TripRow, orders: readonly OrderRow[]): Promise<Check[]> {
  const capacity = trip.vehicle_id ? (await s.vehicle(trip.vehicle_id))?.capacityKg : trip.carrier_vehicle_id ? (await t.carrierVehicles.findOne({ id: trip.carrier_vehicle_id }))?.capacity_kg : null
  const weight = peakWeight(orders.map((o) => ({ loadOn: o.load_on, unloadOn: o.unload_on, weightKg: o.weight_kg })))
  if (!capacity || !weight) return []
  const values = { weight: kilos(weight), capacity: kilos(Number(capacity)) }
  return [weight > Number(capacity) ? { label: __('Yük'), state: 'warn', detail: __('{weight}, aracın kapasitesi {capacity}', values) } : { label: __('Yük'), state: 'ok', detail: __('{weight} / {capacity}', values) }]
}

export async function tripChecks(deps: LogisticsDeps, trip: TripRow, today: string): Promise<Check[]> {
  const orders = await deps.t.orders.find({ trip_id: trip.id })
  const hazardous = orders.some((o) => o.un_no)
  const checks = [...(await documentChecks(deps, trip, today, hazardous)), ...(await loadChecks(deps, trip, orders)), ...(await busyChecks(deps, trip, today))]
  if (hazardous && (trip.status === 'on_road' || trip.status === 'completed')) checks.push(infoCheck(__('U-ETDS bildirimi'), trip.uetds_no, __('Aracın hareketinden sonra en geç 6 saat içinde yapılır')))
  return checks
}

/** Tehlikeli madde taşınıyorsa şoförün SRC5, aracın uygunluk belgesi ve sorumluluk sigortası da aranır. */
async function documentChecks({ t, s }: LogisticsDeps, trip: TripRow, today: string, hazardous: boolean): Promise<Check[]> {
  const forVehicle = hazardous ? (['adr_vehicle', 'adr_insurance'] as const) : []
  const forDriver = hazardous ? (['src5'] as const) : []
  const documentsOf = async (column: OwnerColumn, id: string) => (await t.documents.find({ [column]: id, status: 'current' } as Partial<DocumentRow>)).map((d) => ({ type: d.type, validTo: d.valid_to }))
  const checksOf = async (column: OwnerColumn, ownerId: string, types: readonly DocumentType[]): Promise<Check[]> => {
    const rows = await documentsOf(column, ownerId)
    return types.map((type) => ({ ...documentCheck(typeLabel(type), latest(rows.filter((r) => r.type === type)), today), document: { owner: column.replace(/_id$/, ''), ownerId, type } }))
  }

  if (trip.source === 'own') {
    const checks: Check[] = [infoCheck(__('Araç'), trip.plate)]
    const compliances = await s.compliances(trip.vehicle_id!)
    for (const type of ['inspection', 'traffic_insurance'] as const)
      checks.push(documentCheck(typeLabel(type), compliances && latest(compliances.filter((c) => c.type === type)), today, compliances ? 'missing' : 'unknown'))
    checks.push(...(await checksOf('vehicle_id', trip.vehicle_id!, forVehicle)))
    if (!trip.driver_id) return [...checks, infoCheck(__('Sürücü'), '')]
    const driver = await s.driver(trip.driver_id)
    checks.push(driver ? infoCheck(__('Sürücü'), [driver.name, driver.phone].filter(Boolean).join(', ')) : { label: __('Sürücü'), state: 'unknown', detail: __('Görme izniniz yok') })
    if (driver) checks.push(documentCheck(typeLabel('driving_licence'), driver.licenseValidTo ? { validTo: driver.licenseValidTo } : undefined, today))
    return [...checks, ...(await checksOf('driver_id', trip.driver_id, ['src', 'psychotechnic', ...forDriver]))]
  }

  const carrier = (await t.carriers.findOne({ id: trip.carrier_id! }))!
  const checks: Check[] = [infoCheck(__('Yetki belgesi türü'), carrier.licence && carrier.licence !== 'none' ? carrier.licence : '', carrier.licence === 'none' ? __('Belgesi yok') : undefined), ...(await checksOf('carrier_id', carrier.id, ['licence']))]
  const vehicle = trip.carrier_vehicle_id ? await t.carrierVehicles.findOne({ id: trip.carrier_vehicle_id }) : undefined
  checks.push(infoCheck(__('Plaka'), vehicle?.plate))
  if (vehicle) {
    checks.push(infoCheck(__('Aracın sahibi'), vehicle.ownership === 'unknown' ? '' : [CarrierVehicleOwnershipOptions.find((o) => o.value === vehicle.ownership)?.label, vehicle.owner_name].filter(Boolean).join(', ')))
    checks.push(...(await checksOf('carrier_vehicle_id', vehicle.id, ['registration', 'inspection', 'traffic_insurance', ...(vehicle.ownership === 'rented' ? (['lease'] as const) : []), ...forVehicle])))
  }
  const driver = trip.carrier_driver_id ? await t.carrierDrivers.findOne({ id: trip.carrier_driver_id }) : undefined
  checks.push(infoCheck(__('Şoför'), driver && [driver.name, driver.phone].filter(Boolean).join(', ')))
  if (driver) {
    checks.push(infoCheck(__('Şoförün TCKN’si'), driver.national_id ? __('Kayıtlı') : ''))
    checks.push(...(await checksOf('carrier_driver_id', driver.id, ['driving_licence', 'src', 'psychotechnic', ...forDriver])))
  }
  return checks
}

/** Nakliyeciye iş verilebilir mi; verilemezse nedeni */
export function carrierProblem(carrier: { readonly name: string; readonly active: number; readonly licence: string | null }): string | undefined {
  if (carrier.active !== 1) return __('{name} etkin değil', { name: carrier.name })
  if (CARRIES_OWN_GOODS_ONLY.has(carrier.licence ?? '')) return __('{name} nakliyecisinin {licence} belgesi yalnızca kendi yükünü taşımaya yeter', { name: carrier.name, licence: carrier.licence! })
  return undefined
}

export function checkQueryHandlers(deps: LogisticsDeps) {
  const get: QueryHandlerRegistration<{ id: string }, readonly TripCheckDto[]> = {
    query: GetTripChecks,
    access: { permission: 'logistics.trip.read' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      const trip = await deps.t.trips.findOne({ id })
      if (!trip) throw new NotFoundError(__('Sefer bulunamadı.'))
      return tripChecks(deps, trip, localDate(ctx.now()))
    },
  }
  return [get]
}
