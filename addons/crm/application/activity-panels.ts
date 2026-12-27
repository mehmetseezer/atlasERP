/**
 * Aktiviteler: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/activity-panels.ts, görünüm resources/views/activities/_panel.edge içindedir.
 */
import { dateText } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { ActivityMachine, ActivityKindOptions } from '../contracts/index.ts'
import { toActivity, visibleActivity, type ActivityRow } from './activity.ts'
import type { TeamDirectory } from './team-directory.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { opportunityId: 'opportunity_id' } as const
type PanelField = keyof typeof COLUMNS
export interface ActivityPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: crm.activity.read */
export const FindActivitiesForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, ActivityPanelRow[]>(
  'crm.find-activities-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function activityPanelQueryHandlers(teams: TeamDirectory, table: ScopedTable<ActivityRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, ActivityPanelRow[]> = {
    query: FindActivitiesForPanel,
    access: { permission: 'crm.activity.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(opportunityId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleActivity(ctx, teams))).slice(0, LIMIT)
      return (found).map(toActivity).map((d) => ({
        id: d.id,
        cells: [ActivityKindOptions.find((o) => o.value === d.kind)?.label ?? '', d.subject, dmy(d.dueOn), String(d.durationMin ?? ''), ActivityMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
