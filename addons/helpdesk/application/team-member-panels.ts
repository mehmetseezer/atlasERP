/**
 * Ekip üyeleri: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/team-member-panels.ts, görünüm resources/views/team-members/_panel.edge içindedir.
 */
import { __ } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { toTeamMember, type TeamMemberRow } from './team-member.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { teamId: 'team_id' } as const
type PanelField = keyof typeof COLUMNS
export interface TeamMemberPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: helpdesk.team-member.read */
export const FindTeamMembersForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, TeamMemberPanelRow[]>(
  'helpdesk.find-team-members-for-panel.v1'
)

/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function teamMemberPanelQueryHandlers(table: ScopedTable<TeamMemberRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, TeamMemberPanelRow[]> = {
    query: FindTeamMembersForPanel,
    access: { permission: 'helpdesk.team-member.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(teamId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toTeamMember).map((d) => ({
        id: d.id,
        cells: [d.takesTickets ? __('Evet') : __('Hayır')],
      }))
    },
  }
  return [rows]
}
