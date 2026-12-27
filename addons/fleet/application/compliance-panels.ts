/**
 * Yasal takip: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/compliance-panels.ts, görünüm resources/views/compliances/_panel.edge içindedir.
 */
import { dateText } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { ComplianceTypeOptions } from '../contracts/index.ts'
import { toCompliance, visibleCompliance, type ComplianceRow } from './compliance.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { vehicleId: 'vehicle_id' } as const
type PanelField = keyof typeof COLUMNS
export interface CompliancePanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: fleet.compliance.read */
export const FindCompliancesForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, CompliancePanelRow[]>(
  'fleet.find-compliances-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function compliancePanelQueryHandlers(table: ScopedTable<ComplianceRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, CompliancePanelRow[]> = {
    query: FindCompliancesForPanel,
    access: { permission: 'fleet.compliance.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(vehicleId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleCompliance(ctx))).slice(0, LIMIT)
      return (found).map(toCompliance).map((d) => ({
        id: d.id,
        cells: [d.number, ComplianceTypeOptions.find((o) => o.value === d.type)?.label ?? '', dmy(d.validFrom), dmy(d.validTo)],
      }))
    },
  }
  return [rows]
}
