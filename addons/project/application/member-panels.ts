/**
 * Ekip ve ücretler: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/member-panels.ts, görünüm resources/views/members/_panel.edge içindedir.
 */
import { numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { visibleMember } from './access.ts'
import { costMask, toMember } from './member.ts'
import type { AccessTables, MemberRow } from './rows.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { projectId: 'project_id' } as const
type PanelField = keyof typeof COLUMNS
export interface MemberPanelRow {
  readonly id: string
  readonly userId: string
  readonly cells: readonly string[]
}
/** İzin: project.member.read */
export const FindMembersForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, MemberPanelRow[]>(
  'project.find-members-for-panel.v1'
)

const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function memberPanelQueryHandlers(t: AccessTables & { readonly members: ScopedTable<MemberRow> }) {
  const table = t.members
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, MemberPanelRow[]> = {
    query: FindMembersForPanel,
    access: { permission: 'project.member.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(projectId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = (await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleMember(ctx, t)).slice(0, LIMIT)
      return found.map(toMember).map(await costMask(ctx)).map((d) => ({
        id: d.id,
        userId: d.userId,
        cells: [d.role, num(d.billRate, 2), num(d.costRate, 2)],
      }))
    },
  }
  return [rows]
}
