/** Bakım planları: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { PlanDto } from './plan.ts'

/** İzin: maintenance.plan.export. Bütün kayıtlar. */
export const ExportPlans = defineQuery<Record<string, never>, PlanDto[]>('maintenance.export-plans.v1')
