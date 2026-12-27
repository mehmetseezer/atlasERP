/** Araç markaları ve modelleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Araç sınıfı seçenekleri */
export const VehicleModelBodyOptions = translated([
  { value: 'car', label: 'Otomobil' },
  { value: 'van', label: 'Kamyonet, panelvan' },
  { value: 'minibus', label: 'Minibüs' },
  { value: 'bus', label: 'Otobüs' },
  { value: 'truck', label: 'Kamyon, çekici' },
  { value: 'motorcycle', label: 'Motosiklet' },
  { value: 'other', label: 'Diğer' },
] as const)
export type VehicleModelBody = (typeof VehicleModelBodyOptions)[number]['value']

export interface VehicleModelDto {
  readonly id: string
  readonly brand: string
  readonly name: string
  readonly body: VehicleModelBody
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface VehicleModelInput {
  readonly brand: string
  readonly name: string
  readonly body: VehicleModelBody
  readonly active?: boolean
}

/** İzin: fleet.vehicle-model.read */
export const ListVehicleModels = defineQuery<Record<string, never>, VehicleModelDto[]>('fleet.list-vehicle-models.v1')
/** İzin: fleet.vehicle-model.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageVehicleModels = defineQuery<{ readonly grid: PageRequest }, PageResult<VehicleModelDto>>('fleet.page-vehicle-models.v1')
/** İzin: fleet.vehicle-model.read */
export const GetVehicleModel = defineQuery<{ readonly id: string }, VehicleModelDto>('fleet.get-vehicle-model.v1')
/** İzin: fleet.vehicle-model.create */
export const CreateVehicleModel = defineCommand<VehicleModelInput, VehicleModelDto>('fleet.create-vehicle-model.v1')
/** İzin: fleet.vehicle-model.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateVehicleModel = defineCommand<
  VehicleModelInput & { readonly id: string; readonly version: number },
  VehicleModelDto
>('fleet.update-vehicle-model.v1')
/** İzin: fleet.vehicle-model.delete */
export const DeleteVehicleModel = defineCommand<{ readonly id: string }, void>('fleet.delete-vehicle-model.v1')
