/** Sayaçlar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Birim seçenekleri */
export const MeterUnitOptions = translated([
  { value: 'hour', label: 'Saat' },
  { value: 'km', label: 'Kilometre' },
  { value: 'piece', label: 'Adet' },
  { value: 'cycle', label: 'Çevrim' },
] as const)
export type MeterUnit = (typeof MeterUnitOptions)[number]['value']

export interface MeterDto {
  readonly id: string
  readonly equipmentId: string
  readonly name: string
  readonly unit: MeterUnit
  readonly currentValue: string | null
  readonly totalValue: string | null
  readonly lastReadOn: string | null
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface MeterInput {
  readonly equipmentId: string
  readonly name: string
  readonly unit: MeterUnit
  readonly active?: boolean
}

/** İzin: maintenance.meter.read */
export const ListMeters = defineQuery<Record<string, never>, MeterDto[]>('maintenance.list-meters.v1')
/** İzin: maintenance.meter.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageMeters = defineQuery<{ readonly grid: PageRequest }, PageResult<MeterDto>>('maintenance.page-meters.v1')
/** İzin: maintenance.meter.read */
export const GetMeter = defineQuery<{ readonly id: string }, MeterDto>('maintenance.get-meter.v1')
/** İzin: maintenance.meter.create */
export const CreateMeter = defineCommand<MeterInput, MeterDto>('maintenance.create-meter.v1')
/** İzin: maintenance.meter.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateMeter = defineCommand<
  MeterInput & { readonly id: string; readonly version: number },
  MeterDto
>('maintenance.update-meter.v1')
/** İzin: maintenance.meter.delete */
export const DeleteMeter = defineCommand<{ readonly id: string }, void>('maintenance.delete-meter.v1')
/** Sayaç ekranında başka modüllerin paneli. */
export const MeterPanel = definePanelSlot<{ readonly meterId: string }>(
  'maintenance.meter-panel'
)
