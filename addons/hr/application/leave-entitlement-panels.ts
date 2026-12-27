/**
 * İzin hak edişleri: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/leave-entitlement-panels.ts, görünüm resources/views/leave-entitlements/_panel.edge içindedir.
 */
import { dateText, numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { LeaveEntitlementSourceOptions } from '../contracts/index.ts'
import { toLeaveEntitlement, type LeaveEntitlementRow } from './leave-entitlement.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { employeeId: 'employee_id' } as const
type PanelField = keyof typeof COLUMNS
export interface LeaveEntitlementPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: hr.leave-entitlement.read */
export const FindLeaveEntitlementsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, LeaveEntitlementPanelRow[]>(
  'hr.find-leave-entitlements-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function leaveEntitlementPanelQueryHandlers(table: ScopedTable<LeaveEntitlementRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, LeaveEntitlementPanelRow[]> = {
    query: FindLeaveEntitlementsForPanel,
    access: { permission: 'hr.leave-entitlement.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(employeeId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['granted_on', 'desc']], limit: LIMIT })
      return (found).map(toLeaveEntitlement).map((d) => ({
        id: d.id,
        cells: [dmy(d.grantedOn), num(d.days, 0), LeaveEntitlementSourceOptions.find((o) => o.value === d.source)?.label ?? '', String(d.seniorityYear ?? '')],
      }))
    },
  }
  return [rows]
}
