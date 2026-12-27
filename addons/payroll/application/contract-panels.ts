/**
 * Ücret tanımları: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/contract-panels.ts, görünüm resources/views/contracts/_panel.edge içindedir.
 */
import { __ } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { ContractWageTypeOptions } from '../contracts/index.ts'
import { toContract, type ContractRow } from './contract.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { employeeId: 'employee_id' } as const
type PanelField = keyof typeof COLUMNS
export interface ContractPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: payroll.contract.read */
export const FindContractsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, ContractPanelRow[]>(
  'payroll.find-contracts-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function contractPanelQueryHandlers(table: ScopedTable<ContractRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, ContractPanelRow[]> = {
    query: FindContractsForPanel,
    access: { permission: 'payroll.contract.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(employeeId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toContract).map((d) => ({
        id: d.id,
        cells: [d.number, dmy(d.validFrom), d.isMinimumWage ? __('Evet') : __('Hayır'), ContractWageTypeOptions.find((o) => o.value === d.wageType)?.label ?? ''],
      }))
    },
  }
  return [rows]
}
