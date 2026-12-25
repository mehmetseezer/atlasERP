/** Planlama kuralları: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { PlanningRuleDto } from './planning-rule.ts'

/** İzin: manufacturing.planning-rule.export. Bütün kayıtlar. */
export const ExportPlanningRules = defineQuery<Record<string, never>, PlanningRuleDto[]>('manufacturing.export-planning-rules.v1')
