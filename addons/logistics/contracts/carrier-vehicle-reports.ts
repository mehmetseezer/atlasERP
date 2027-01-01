/** Dış araçlar: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { CarrierVehicleDto } from './carrier-vehicle.ts'

/** İzin: logistics.carrier-vehicle.export. Bütün kayıtlar. */
export const ExportCarrierVehicles = defineQuery<Record<string, never>, CarrierVehicleDto[]>('logistics.export-carrier-vehicles.v1')
