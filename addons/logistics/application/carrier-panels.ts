/**
 * Nakliyeciler: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/carrier-panels.ts, görünüm resources/views/carriers/_panel.edge içindedir.
 */
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { CarrierKindOptions, CarrierLicenceOptions } from '../contracts/index.ts'
import { toCarrier, type CarrierRow } from './carrier.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { partnerId: 'partner_id' } as const
type PanelField = keyof typeof COLUMNS
export interface CarrierPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: logistics.carrier.read */
export const FindCarriersForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, CarrierPanelRow[]>(
  'logistics.find-carriers-for-panel.v1'
)

/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function carrierPanelQueryHandlers(table: ScopedTable<CarrierRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, CarrierPanelRow[]> = {
    query: FindCarriersForPanel,
    access: { permission: 'logistics.carrier.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(partnerId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toCarrier).map((d) => ({
        id: d.id,
        cells: [d.name, CarrierKindOptions.find((o) => o.value === d.kind)?.label ?? '', CarrierLicenceOptions.find((o) => o.value === d.licence)?.label ?? '', d.licenceNo],
      }))
    },
  }
  return [rows]
}
