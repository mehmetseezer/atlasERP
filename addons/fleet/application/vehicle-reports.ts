/**
 * Araçlar: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportVehicles,
  type VehicleDto,
} from '../contracts/index.ts'
import { toVehicle, visibleVehicle, type VehicleRow } from './vehicle.ts'

const EXPORT = { permission: 'fleet.vehicle.export' } as const

export function vehicleReportQueryHandlers(table: ScopedTable<VehicleRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, VehicleDto[]> = {
    query: ExportVehicles,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleVehicle(ctx))).map(toVehicle)
    },
  }
  return [all]
}
