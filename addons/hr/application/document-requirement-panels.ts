/**
 * Belge zorunlulukları: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/document-requirement-panels.ts, görünüm resources/views/document-requirements/_panel.edge içindedir.
 */
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { toDocumentRequirement, type DocumentRequirementRow } from './document-requirement.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { typeId: 'type_id' } as const
type PanelField = keyof typeof COLUMNS
export interface DocumentRequirementPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: hr.document-requirement.read */
export const FindDocumentRequirementsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, DocumentRequirementPanelRow[]>(
  'hr.find-document-requirements-for-panel.v1'
)

/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function documentRequirementPanelQueryHandlers(table: ScopedTable<DocumentRequirementRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, DocumentRequirementPanelRow[]> = {
    query: FindDocumentRequirementsForPanel,
    access: { permission: 'hr.document-requirement.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(typeId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toDocumentRequirement).map((d) => ({
        id: d.id,
        cells: [],
      }))
    },
  }
  return [rows]
}
