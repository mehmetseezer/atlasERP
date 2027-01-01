/**
 * Dış araçlar: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportCarrierVehicles,
  type CarrierVehicleDto,
} from '../contracts/index.ts'
import { toCarrierVehicle, type CarrierVehicleRow } from './carrier-vehicle.ts'

const EXPORT = { permission: 'logistics.carrier-vehicle.export' } as const

export function carrierVehicleReportQueryHandlers(table: ScopedTable<CarrierVehicleRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, CarrierVehicleDto[]> = {
    query: ExportCarrierVehicles,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toCarrierVehicle)
    },
  }
  return [all]
}
