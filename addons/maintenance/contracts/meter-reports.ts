/** Sayaçlar: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { MeterDto } from './meter.ts'

/** İzin: maintenance.meter.export. Bütün kayıtlar. */
export const ExportMeters = defineQuery<Record<string, never>, MeterDto[]>('maintenance.export-meters.v1')
