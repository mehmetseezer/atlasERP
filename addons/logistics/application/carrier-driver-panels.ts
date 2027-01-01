/**
 * Dış şoförler: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/carrier-driver-panels.ts, görünüm resources/views/carrier-drivers/_panel.edge içindedir.
 */
import { __ } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { CarrierDriverLicenceClassOptions } from '../contracts/index.ts'
import { toCarrierDriver, type CarrierDriverRow } from './carrier-driver.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { carrierId: 'carrier_id' } as const
type PanelField = keyof typeof COLUMNS
export interface CarrierDriverPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: logistics.carrier-driver.read */
export const FindCarrierDriversForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, CarrierDriverPanelRow[]>(
  'logistics.find-carrier-drivers-for-panel.v1'
)

/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function carrierDriverPanelQueryHandlers(table: ScopedTable<CarrierDriverRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, CarrierDriverPanelRow[]> = {
    query: FindCarrierDriversForPanel,
    access: { permission: 'logistics.carrier-driver.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(carrierId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toCarrierDriver).map((d) => ({
        id: d.id,
        cells: [d.name, d.phone, CarrierDriverLicenceClassOptions.find((o) => o.value === d.licenceClass)?.label ?? '', d.active ? __('Evet') : __('Hayır')],
      }))
    },
  }
  return [rows]
}
