/** Dış araçlar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Aracın sahibi seçenekleri */
export const CarrierVehicleOwnershipOptions = translated([
  { value: 'own', label: 'Şoförün öz malı' },
  { value: 'company', label: 'Nakliyeci şirketin aracı' },
  { value: 'rented', label: 'Kiralık' },
  { value: 'unknown', label: 'Bilinmiyor' },
] as const)
export type CarrierVehicleOwnership = (typeof CarrierVehicleOwnershipOptions)[number]['value']

/** Araç tipi seçenekleri */
export const CarrierVehicleBodyOptions = translated([
  { value: 'van', label: 'Panelvan' },
  { value: 'pickup', label: 'Kamyonet' },
  { value: 'truck', label: 'Kamyon (6, 10 teker)' },
  { value: 'long_truck', label: 'Kırkayak' },
  { value: 'semi', label: 'Tır (çekici ve dorse)' },
  { value: 'lowbed', label: 'Lowbed' },
  { value: 'other', label: 'Diğer' },
] as const)
export type CarrierVehicleBody = (typeof CarrierVehicleBodyOptions)[number]['value']

export interface CarrierVehicleDto {
  readonly id: string
  readonly plate: string
  readonly carrierId: string
  readonly ownership: CarrierVehicleOwnership
  readonly ownerName: string
  readonly body: CarrierVehicleBody | null
  readonly trailerPlate: string
  readonly capacityKg: number | null
  readonly active: boolean
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface CarrierVehicleInput {
  readonly plate: string
  readonly carrierId: string
  readonly ownership: CarrierVehicleOwnership
  readonly ownerName?: string
  readonly body?: CarrierVehicleBody
  readonly trailerPlate?: string
  readonly capacityKg?: number
  readonly active?: boolean
  readonly notes?: string
}

/** İzin: logistics.carrier-vehicle.read */
export const ListCarrierVehicles = defineQuery<Record<string, never>, CarrierVehicleDto[]>('logistics.list-carrier-vehicles.v1')
/** İzin: logistics.carrier-vehicle.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageCarrierVehicles = defineQuery<{ readonly grid: PageRequest }, PageResult<CarrierVehicleDto>>('logistics.page-carrier-vehicles.v1')
/** İzin: logistics.carrier-vehicle.read */
export const GetCarrierVehicle = defineQuery<{ readonly id: string }, CarrierVehicleDto>('logistics.get-carrier-vehicle.v1')
/** İzin: logistics.carrier-vehicle.create */
export const CreateCarrierVehicle = defineCommand<CarrierVehicleInput, CarrierVehicleDto>('logistics.create-carrier-vehicle.v1')
/** İzin: logistics.carrier-vehicle.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateCarrierVehicle = defineCommand<
  CarrierVehicleInput & { readonly id: string; readonly version: number },
  CarrierVehicleDto
>('logistics.update-carrier-vehicle.v1')
/** İzin: logistics.carrier-vehicle.delete */
export const DeleteCarrierVehicle = defineCommand<{ readonly id: string }, void>('logistics.delete-carrier-vehicle.v1')
/** Dış araç ekranında başka modüllerin paneli. */
export const CarrierVehiclePanel = definePanelSlot<{ readonly carrierVehicleId: string }>(
  'logistics.carrier-vehicle-panel'
)
