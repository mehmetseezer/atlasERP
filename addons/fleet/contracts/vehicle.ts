/** Araçlar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type StateTone, type CustomFieldDefinition, type CustomFieldValues, type PageRequest, type PageResult } from '@atlas/sdk'

/** Yakıt türü seçenekleri */
export const VehicleFuelTypeOptions = translated([
  { value: 'diesel', label: 'Motorin' },
  { value: 'gasoline', label: 'Benzin' },
  { value: 'lpg', label: 'LPG' },
  { value: 'hybrid', label: 'Hibrit' },
  { value: 'electric', label: 'Elektrik' },
] as const)
export type VehicleFuelType = (typeof VehicleFuelTypeOptions)[number]['value']

/** Kullanım amacı seçenekleri */
export const VehicleUsageOptions = translated([
  { value: 'private', label: 'Hususi' },
  { value: 'commercial', label: 'Ticari' },
] as const)
export type VehicleUsage = (typeof VehicleUsageOptions)[number]['value']

/** Mülkiyet seçenekleri */
export const VehicleOwnershipOptions = translated([
  { value: 'owned', label: 'Öz mal' },
  { value: 'rented', label: 'Kiralık' },
  { value: 'leasing', label: 'Leasing' },
] as const)
export type VehicleOwnership = (typeof VehicleOwnershipOptions)[number]['value']

export interface VehicleDto {
  readonly id: string
  readonly plate: string
  readonly modelId: string
  readonly year: number | null
  readonly capacityKg: number | null
  readonly fuelType: VehicleFuelType
  readonly usage: VehicleUsage
  readonly vin: string
  readonly engineNo: string
  readonly registrationNo: string
  readonly registeredOn: string | null
  readonly ownership: VehicleOwnership
  readonly lessorId: string
  readonly contractStart: string | null
  readonly contractEnd: string | null
  readonly monthlyRent: string | null
  readonly assetId: string
  readonly departmentId: string
  readonly managerId: string | null
  readonly driverId: string | null
  readonly driverUserId: string | null
  readonly odometer: number | null
  readonly totalKm: number | null
  readonly soldOn: string | null
  readonly notes: string
  readonly status: VehicleStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface VehicleInput {
  readonly plate: string
  readonly modelId: string
  readonly year?: number
  readonly capacityKg?: number
  readonly fuelType: VehicleFuelType
  readonly usage: VehicleUsage
  readonly vin?: string
  readonly engineNo?: string
  readonly registrationNo?: string
  readonly registeredOn?: string
  readonly ownership: VehicleOwnership
  readonly lessorId?: string
  readonly contractStart?: string
  readonly contractEnd?: string
  readonly monthlyRent?: string
  readonly assetId?: string
  readonly departmentId?: string
  readonly managerId?: string
  readonly notes?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: fleet.vehicle.read */
export const ListVehicles = defineQuery<Record<string, never>, VehicleDto[]>('fleet.list-vehicles.v1')
/** İzin: fleet.vehicle.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageVehicles = defineQuery<{ readonly grid: PageRequest }, PageResult<VehicleDto>>('fleet.page-vehicles.v1')
/** İzin: fleet.vehicle.read */
export const GetVehicle = defineQuery<{ readonly id: string }, VehicleDto>('fleet.get-vehicle.v1')
/** İzin: fleet.vehicle.create */
export const CreateVehicle = defineCommand<VehicleInput, VehicleDto>('fleet.create-vehicle.v1')
/** İzin: fleet.vehicle.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateVehicle = defineCommand<
  VehicleInput & { readonly id: string; readonly version: number },
  VehicleDto
>('fleet.update-vehicle.v1')
/** İzin: fleet.vehicle.delete */
export const DeleteVehicle = defineCommand<{ readonly id: string }, void>('fleet.delete-vehicle.v1')

export type VehicleStatus = 'active' | 'in_service' | 'inactive' | 'sold'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const VehicleMachine = translated({
  initial: 'active',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['active', 'in_service', 'inactive'],
  states: [
    { id: 'active', label: 'Kullanımda', tone: 'success' },
    { id: 'in_service', label: 'Serviste', tone: 'warning', aside: true },
    { id: 'inactive', label: 'Kullanım dışı' },
    { id: 'sold', label: 'Satıldı' },
  ],
  transitions: [
    { id: 'service', label: 'Servise al', from: ['active'], to: 'in_service', group: 'Süreç' },
    { id: 'activate', label: 'Kullanıma al', from: ['in_service', 'inactive'], to: 'active', group: 'Süreç' },
    { id: 'deactivate', label: 'Kullanım dışı bırak', from: ['active', 'in_service'], to: 'inactive', group: 'Süreç' },
    { id: 'sell', label: 'Satıldı işaretle', from: ['inactive'], to: 'sold', group: 'Süreç' },
  ],
} as const satisfies {
  initial: VehicleStatus
  editable: readonly VehicleStatus[]
  states: ReadonlyArray<{ id: VehicleStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly VehicleStatus[]; to: VehicleStatus; group: string }>
})

/** İzin: fleet.vehicle.service. Servise al: active → in_service */
export const ServiceVehicle = defineCommand<{ readonly id: string; readonly version: number }, VehicleDto>(
  'fleet.service-vehicle.v1'
)

/** İzin: fleet.vehicle.activate. Kullanıma al: in_service | inactive → active */
export const ActivateVehicle = defineCommand<{ readonly id: string; readonly version: number }, VehicleDto>(
  'fleet.activate-vehicle.v1'
)

/** İzin: fleet.vehicle.deactivate. Kullanım dışı bırak: active | in_service → inactive */
export const DeactivateVehicle = defineCommand<{ readonly id: string; readonly version: number }, VehicleDto>(
  'fleet.deactivate-vehicle.v1'
)

/** İzin: fleet.vehicle.sell. Satıldı işaretle: inactive → sold */
export const SellVehicle = defineCommand<{ readonly id: string; readonly version: number; readonly soldOn: string }, VehicleDto>(
  'fleet.sell-vehicle.v1'
)
/** İzin: fleet.vehicle.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListVehicleLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('fleet.list-vehicle-link-choices.v1')
/** İzin: fleet.vehicle.read. Bağlı kayıtlardan okunan bilgiler; görme izni olmayan bağlantı atlanır. */
export const GetVehicleLinked = defineQuery<{ readonly id: string }, Array<{ readonly label: string; readonly value: string }>>(
  'fleet.get-vehicle-linked.v1'
)
/** Araç ekranında başka modüllerin paneli. */
export const VehiclePanel = definePanelSlot<{ readonly vehicleId: string; readonly status: string }>(
  'fleet.vehicle-panel'
)
export interface VehicleTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: fleet.vehicle.read. Kaydın geçmişi, en yeni önce. */
export const GetVehicleTimeline = defineQuery<{ readonly id: string }, VehicleTimelineItem[]>('fleet.get-vehicle-timeline.v1')
/** İzin: fleet.vehicle.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetVehicleCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'fleet.get-vehicle-custom-fields.v1'
)
