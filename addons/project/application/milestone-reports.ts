/**
 * Kilometre taşları: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ExportMilestones,
  type MilestoneDto,
} from '../contracts/index.ts'
import { visibleItem } from './access.ts'
import { toMilestone } from './milestone.ts'
import type { ProjectAppTables } from './rows.ts'

const EXPORT = { permission: 'project.milestone.export' } as const

export function milestoneReportQueryHandlers(t: ProjectAppTables) {
  const table = t.milestones
  const all: QueryHandlerRegistration<Record<string, never>, MilestoneDto[]> = {
    query: ExportMilestones,
    access: EXPORT,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleItem(ctx, t)).map(toMilestone)
    },
  }
  return [all]
}
