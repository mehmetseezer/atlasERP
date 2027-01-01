/** Nakliyeciler: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { CarrierDto } from './carrier.ts'

/** İzin: logistics.carrier.export. Bütün kayıtlar. */
export const ExportCarriers = defineQuery<Record<string, never>, CarrierDto[]>('logistics.export-carriers.v1')
