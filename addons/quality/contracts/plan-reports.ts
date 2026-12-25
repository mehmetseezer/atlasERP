/** Kontrol planları: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { PlanDto } from './plan.ts'

/** İzin: quality.plan.export. Bütün kayıtlar. */
export const ExportPlans = defineQuery<Record<string, never>, PlanDto[]>('quality.export-plans.v1')
