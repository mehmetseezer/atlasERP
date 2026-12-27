/**
 * İstihdam dönemleri: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/employment-panels.ts, görünüm resources/views/employments/_panel.edge içindedir.
 */
import { dateText } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { EmploymentMachine, EmploymentContractTypeOptions, EmploymentWorkTypeOptions } from '../contracts/index.ts'
import { toEmployment, type EmploymentRow } from './employment.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { employeeId: 'employee_id' } as const
type PanelField = keyof typeof COLUMNS
export interface EmploymentPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: hr.employment.read */
export const FindEmploymentsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, EmploymentPanelRow[]>(
  'hr.find-employments-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function employmentPanelQueryHandlers(table: ScopedTable<EmploymentRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, EmploymentPanelRow[]> = {
    query: FindEmploymentsForPanel,
    access: { permission: 'hr.employment.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(employeeId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toEmployment).map((d) => ({
        id: d.id,
        cells: [d.number, dmy(d.startDate), EmploymentContractTypeOptions.find((o) => o.value === d.contractType)?.label ?? '', EmploymentWorkTypeOptions.find((o) => o.value === d.workType)?.label ?? '', EmploymentMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
