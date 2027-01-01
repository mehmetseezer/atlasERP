/** Belgenin türü ve kime ait olduğu: bildirimde ve çalışma alanında görünen ad. */
import { __ } from '@atlas/kernel'
import { DocumentTypeOptions } from '../contracts/index.ts'
import type { LogisticsDeps } from './deps.ts'
import type { DocumentRow } from './document.ts'

async function ownerName({ t, s }: LogisticsDeps, row: DocumentRow): Promise<string> {
  if (row.carrier_id) return (await t.carriers.findOne({ id: row.carrier_id }))?.name ?? ''
  if (row.carrier_vehicle_id) return (await t.carrierVehicles.findOne({ id: row.carrier_vehicle_id }))?.plate ?? ''
  if (row.carrier_driver_id) return (await t.carrierDrivers.findOne({ id: row.carrier_driver_id }))?.name ?? ''
  if (row.vehicle_id) return (await s.vehicle(row.vehicle_id))?.plate ?? __('Kendi aracımız')
  if (row.driver_id) return (await s.driver(row.driver_id))?.name ?? __('Kendi sürücümüz')
  return __('Şirketimiz')
}

export async function documentLabel(deps: LogisticsDeps, row: DocumentRow): Promise<{ owner: string; type: string }> {
  const type = DocumentTypeOptions.find((o) => o.value === row.type)!.label
  return { owner: await ownerName(deps, row), type: row.type === 'other' || row.type === 'contract' ? row.title || type : type }
}

export async function describeDocument(deps: LogisticsDeps, row: DocumentRow): Promise<string> {
  const { owner, type } = await documentLabel(deps, row)
  return [owner, type, row.valid_to?.split('-').reverse().join('.')].filter(Boolean).join(' · ')
}
