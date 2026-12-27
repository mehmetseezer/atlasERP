/**
 * Fırsatlar: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/opportunity-panels.ts, görünüm resources/views/opportunities/_panel.edge içindedir.
 */
import { dateText, numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { OpportunityMachine } from '../contracts/index.ts'
import { toOpportunity, visibleOpportunity, type OpportunityRow } from './opportunity.ts'
import { withOpportunityTotals, type OpportunityLineRow } from './opportunity-line.ts'
import type { TeamDirectory } from './team-directory.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { partnerId: 'partner_id' } as const
type PanelField = keyof typeof COLUMNS
export interface OpportunityPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: crm.opportunity.read */
export const FindOpportunitiesForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, OpportunityPanelRow[]>(
  'crm.find-opportunities-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function opportunityPanelQueryHandlers(teams: TeamDirectory, table: ScopedTable<OpportunityRow>, lines: ScopedTable<OpportunityLineRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, OpportunityPanelRow[]> = {
    query: FindOpportunitiesForPanel,
    access: { permission: 'crm.opportunity.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(partnerId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleOpportunity(ctx, teams))).slice(0, LIMIT)
      return (await withOpportunityTotals(lines, found)).map(toOpportunity).map((d) => ({
        id: d.id,
        cells: [d.number, d.name, num(d.expectedRevenue, 2), dmy(d.expectedClose), num(d.amountTotal, 2), OpportunityMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
