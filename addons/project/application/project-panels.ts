/**
 * Projeler: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/project-panels.ts, görünüm resources/views/projects/_panel.edge içindedir.
 */
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { ProjectMachine, ProjectBillingTypeOptions, ProjectPrivacyOptions } from '../contracts/index.ts'
import { toProject } from './project.ts'
import { visibleProject } from './access.ts'
import type { AccessTables, ProjectRow } from './rows.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { partnerId: 'partner_id' } as const
type PanelField = keyof typeof COLUMNS
export interface ProjectPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: project.project.read */
export const FindProjectsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, ProjectPanelRow[]>(
  'project.find-projects-for-panel.v1'
)

/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function projectPanelQueryHandlers(t: AccessTables & { readonly projects: ScopedTable<ProjectRow> }) {
  const table = t.projects
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, ProjectPanelRow[]> = {
    query: FindProjectsForPanel,
    access: { permission: 'project.project.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(partnerId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleProject(ctx, t))).slice(0, LIMIT)
      return (found).map(toProject).map((d) => ({
        id: d.id,
        cells: [d.code, d.name, ProjectBillingTypeOptions.find((o) => o.value === d.billingType)?.label ?? '', ProjectPrivacyOptions.find((o) => o.value === d.privacy)?.label ?? '', ProjectMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
