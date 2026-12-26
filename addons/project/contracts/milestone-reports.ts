/** Kilometre taşları: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { MilestoneDto } from './milestone.ts'

/** İzin: project.milestone.export. Bütün kayıtlar. */
export const ExportMilestones = defineQuery<Record<string, never>, MilestoneDto[]>('project.export-milestones.v1')
