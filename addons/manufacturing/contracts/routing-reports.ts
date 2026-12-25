/** Rotalar: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { RoutingDto } from './routing.ts'

/** İzin: manufacturing.routing.export. Bütün kayıtlar. */
export const ExportRoutings = defineQuery<Record<string, never>, RoutingDto[]>('manufacturing.export-routings.v1')
