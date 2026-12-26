/** Satış ekipleri: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { TeamDto } from './team.ts'

/** İzin: sales.team.export. Bütün kayıtlar. */
export const ExportTeams = defineQuery<Record<string, never>, TeamDto[]>('sales.export-teams.v1')
