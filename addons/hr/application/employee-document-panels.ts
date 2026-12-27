/**
 * Personel belgeleri: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/employee-document-panels.ts, görünüm resources/views/employee-documents/_panel.edge içindedir.
 */
import { dateText } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { toEmployeeDocument, visibleEmployeeDocument, type EmployeeDocumentRow } from './employee-document.ts'
import type { PeopleTables } from './rows.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { employeeId: 'employee_id' } as const
type PanelField = keyof typeof COLUMNS
export interface EmployeeDocumentPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: hr.employee-document.read */
export const FindEmployeeDocumentsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, EmployeeDocumentPanelRow[]>(
  'hr.find-employee-documents-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function employeeDocumentPanelQueryHandlers(people: PeopleTables, table: ScopedTable<EmployeeDocumentRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, EmployeeDocumentPanelRow[]> = {
    query: FindEmployeeDocumentsForPanel,
    access: { permission: 'hr.employee-document.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(employeeId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleEmployeeDocument(ctx, people))).slice(0, LIMIT)
      return (found).map(toEmployeeDocument).map((d) => ({
        id: d.id,
        cells: [d.number, d.documentNo, dmy(d.issuedOn), dmy(d.validUntil)],
      }))
    },
  }
  return [rows]
}
