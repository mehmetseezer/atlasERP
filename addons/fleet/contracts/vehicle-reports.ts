/** Araçlar: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { VehicleDto } from './vehicle.ts'

/** İzin: fleet.vehicle.export. Bütün kayıtlar. */
export const ExportVehicles = defineQuery<Record<string, never>, VehicleDto[]>('fleet.export-vehicles.v1')
