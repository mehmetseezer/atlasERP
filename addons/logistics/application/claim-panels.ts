/**
 * Hasar ve eksik mal: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/claim-panels.ts, görünüm resources/views/claims/_panel.edge içindedir.
 */
import { dateText } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { ClaimMachine, ClaimKindOptions } from '../contracts/index.ts'
import { toClaim, type ClaimRow } from './claim.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { orderId: 'order_id' } as const
type PanelField = keyof typeof COLUMNS
export interface ClaimPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: logistics.claim.read */
export const FindClaimsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, ClaimPanelRow[]>(
  'logistics.find-claims-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function claimPanelQueryHandlers(table: ScopedTable<ClaimRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, ClaimPanelRow[]> = {
    query: FindClaimsForPanel,
    access: { permission: 'logistics.claim.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(orderId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toClaim).map((d) => ({
        id: d.id,
        cells: [d.number, ClaimKindOptions.find((o) => o.value === d.kind)?.label ?? '', dmy(d.foundOn), d.description, ClaimMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
