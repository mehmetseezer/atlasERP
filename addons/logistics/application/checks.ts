/** Seferin araç, şoför ve nakliyeci bilgileri tam mı; belgelerin süresi geçmiş mi? */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type QueryHandlerRegistration } from '@atlas/sdk'
import { CarrierVehicleOwnershipOptions, DocumentTypeOptions, GetTripChecks, type DocumentType, type TripCheckDto } from '../contracts/index.ts'
import { CARRIES_OWN_GOODS_ONLY, documentCheck, infoCheck, latest, type Check } from '../domain/readiness.ts'
import type { LogisticsDeps } from './deps.ts'
import type { DocumentRow } from './document.ts'
import type { TripRow } from './trip.ts'

type OwnerColumn = 'carrier_id' | 'carrier_vehicle_id' | 'carrier_driver_id' | 'vehicle_id' | 'driver_id'
const typeLabel = (type: DocumentType) => DocumentTypeOptions.find((o) => o.value === type)!.label

export async function tripChecks({ t, s }: LogisticsDeps, trip: TripRow, today: string): Promise<Check[]> {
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
    if (!trip.driver_id) return [...checks, infoCheck(__('Sürücü'), '')]
    const driver = await s.driver(trip.driver_id)
    checks.push(driver ? infoCheck(__('Sürücü'), [driver.name, driver.phone].filter(Boolean).join(', ')) : { label: __('Sürücü'), state: 'unknown', detail: __('Görme izniniz yok') })
    if (driver) checks.push(documentCheck(typeLabel('driving_licence'), driver.licenseValidTo ? { validTo: driver.licenseValidTo } : undefined, today))
    return [...checks, ...(await checksOf('driver_id', trip.driver_id, ['src', 'psychotechnic']))]
  }

  const carrier = (await t.carriers.findOne({ id: trip.carrier_id! }))!
  const checks: Check[] = [infoCheck(__('Yetki belgesi türü'), carrier.licence && carrier.licence !== 'none' ? carrier.licence : '', carrier.licence === 'none' ? __('Belgesi yok') : undefined), ...(await checksOf('carrier_id', carrier.id, ['licence']))]
  const vehicle = trip.carrier_vehicle_id ? await t.carrierVehicles.findOne({ id: trip.carrier_vehicle_id }) : undefined
  checks.push(infoCheck(__('Plaka'), vehicle?.plate))
  if (vehicle) {
    checks.push(infoCheck(__('Aracın sahibi'), vehicle.ownership === 'unknown' ? '' : [CarrierVehicleOwnershipOptions.find((o) => o.value === vehicle.ownership)?.label, vehicle.owner_name].filter(Boolean).join(', ')))
    checks.push(...(await checksOf('carrier_vehicle_id', vehicle.id, ['registration', 'inspection', 'traffic_insurance', ...(vehicle.ownership === 'rented' ? (['lease'] as const) : [])])))
  }
  const driver = trip.carrier_driver_id ? await t.carrierDrivers.findOne({ id: trip.carrier_driver_id }) : undefined
  checks.push(infoCheck(__('Şoför'), driver && [driver.name, driver.phone].filter(Boolean).join(', ')))
  if (driver) {
    checks.push(infoCheck(__('Şoförün TCKN’si'), driver.national_id ? __('Kayıtlı') : ''))
    checks.push(...(await checksOf('carrier_driver_id', driver.id, ['driving_licence', 'src', 'psychotechnic'])))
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
