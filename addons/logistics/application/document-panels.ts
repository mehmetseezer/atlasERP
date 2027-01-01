/**
 * Belgeler: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/document-panels.ts, görünüm resources/views/documents/_panel.edge içindedir.
 */
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { DocumentMachine, DocumentOwnerOptions, DocumentTypeOptions } from '../contracts/index.ts'
import { toDocument, type DocumentRow } from './document.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { carrierId: 'carrier_id', carrierVehicleId: 'carrier_vehicle_id', carrierDriverId: 'carrier_driver_id', vehicleId: 'vehicle_id', driverId: 'driver_id' } as const
type PanelField = keyof typeof COLUMNS
export interface DocumentPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: logistics.document.read */
export const FindDocumentsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, DocumentPanelRow[]>(
  'logistics.find-documents-for-panel.v1'
)

/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function documentPanelQueryHandlers(table: ScopedTable<DocumentRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, DocumentPanelRow[]> = {
    query: FindDocumentsForPanel,
    access: { permission: 'logistics.document.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(carrierId|carrierVehicleId|carrierDriverId|vehicleId|driverId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toDocument).map((d) => ({
        id: d.id,
        cells: [d.number, DocumentOwnerOptions.find((o) => o.value === d.owner)?.label ?? '', DocumentTypeOptions.find((o) => o.value === d.type)?.label ?? '', d.title, DocumentMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
