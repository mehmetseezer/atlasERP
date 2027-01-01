/**
 * Dış araçlar: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/carrier-vehicle-panels.ts, görünüm resources/views/carrier-vehicles/_panel.edge içindedir.
 */
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { CarrierVehicleOwnershipOptions, CarrierVehicleBodyOptions } from '../contracts/index.ts'
import { toCarrierVehicle, type CarrierVehicleRow } from './carrier-vehicle.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { carrierId: 'carrier_id' } as const
type PanelField = keyof typeof COLUMNS
export interface CarrierVehiclePanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: logistics.carrier-vehicle.read */
export const FindCarrierVehiclesForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, CarrierVehiclePanelRow[]>(
  'logistics.find-carrier-vehicles-for-panel.v1'
)

/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function carrierVehiclePanelQueryHandlers(table: ScopedTable<CarrierVehicleRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, CarrierVehiclePanelRow[]> = {
    query: FindCarrierVehiclesForPanel,
    access: { permission: 'logistics.carrier-vehicle.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(carrierId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toCarrierVehicle).map((d) => ({
        id: d.id,
        cells: [d.plate, CarrierVehicleOwnershipOptions.find((o) => o.value === d.ownership)?.label ?? '', d.ownerName, CarrierVehicleBodyOptions.find((o) => o.value === d.body)?.label ?? ''],
      }))
    },
  }
  return [rows]
}
