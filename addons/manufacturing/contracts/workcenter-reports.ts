/** İş merkezleri: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { WorkcenterDto } from './workcenter.ts'

/** İzin: manufacturing.workcenter.export. Bütün kayıtlar. */
export const ExportWorkcenters = defineQuery<Record<string, never>, WorkcenterDto[]>('manufacturing.export-workcenters.v1')
