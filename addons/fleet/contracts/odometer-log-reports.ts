/** Km okumaları: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { OdometerLogDto } from './odometer-log.ts'

/** İzin: fleet.odometer-log.export. Bütün kayıtlar. */
export const ExportOdometerLogs = defineQuery<Record<string, never>, OdometerLogDto[]>('fleet.export-odometer-logs.v1')
