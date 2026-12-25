/** Sayaç okumaları: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { MeterReadingDto } from './meter-reading.ts'

/** İzin: maintenance.meter-reading.export. Bütün kayıtlar. */
export const ExportMeterReadings = defineQuery<Record<string, never>, MeterReadingDto[]>('maintenance.export-meter-readings.v1')
