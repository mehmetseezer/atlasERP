/** Dış şoförler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Ehliyet sınıfı seçenekleri */
export const CarrierDriverLicenceClassOptions = translated([
  { value: 'B', label: 'B' },
  { value: 'BE', label: 'BE' },
  { value: 'C1', label: 'C1' },
  { value: 'C1E', label: 'C1E' },
  { value: 'C', label: 'C' },
  { value: 'CE', label: 'CE' },
] as const)
export type CarrierDriverLicenceClass = (typeof CarrierDriverLicenceClassOptions)[number]['value']

export interface CarrierDriverDto {
  readonly id: string
  readonly name: string
  readonly carrierId: string
  /** Maskeli; açık değeri RevealCarrierDriver verir */
  readonly nationalId: string
  readonly phone: string
  readonly licenceClass: CarrierDriverLicenceClass | null
  readonly active: boolean
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface CarrierDriverInput {
  readonly name: string
  readonly carrierId: string
  /** Güncellemede maskeli değer verilirse kayıttaki korunur */
  readonly nationalId?: string
  readonly phone?: string
  readonly licenceClass?: CarrierDriverLicenceClass
  readonly active?: boolean
  readonly notes?: string
}

/** İzin: logistics.carrier-driver.read */
export const ListCarrierDrivers = defineQuery<Record<string, never>, CarrierDriverDto[]>('logistics.list-carrier-drivers.v1')
/** İzin: logistics.carrier-driver.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageCarrierDrivers = defineQuery<{ readonly grid: PageRequest }, PageResult<CarrierDriverDto>>('logistics.page-carrier-drivers.v1')
/** İzin: logistics.carrier-driver.read */
export const GetCarrierDriver = defineQuery<{ readonly id: string }, CarrierDriverDto>('logistics.get-carrier-driver.v1')
/** İzin: logistics.carrier-driver.create */
export const CreateCarrierDriver = defineCommand<CarrierDriverInput, CarrierDriverDto>('logistics.create-carrier-driver.v1')
/** İzin: logistics.carrier-driver.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateCarrierDriver = defineCommand<
  CarrierDriverInput & { readonly id: string; readonly version: number },
  CarrierDriverDto
>('logistics.update-carrier-driver.v1')
/** İzin: logistics.carrier-driver.delete */
export const DeleteCarrierDriver = defineCommand<{ readonly id: string }, void>('logistics.delete-carrier-driver.v1')
/** Gizli alanların açık değerleri */
export interface CarrierDriverSecrets {
  readonly nationalId: string
}
/** İzin: logistics.carrier-driver.reveal. Komuttur: her görüntüleme aynı işlemde denetim kaydına yazılır. */
export const RevealCarrierDriver = defineCommand<{ readonly id: string }, CarrierDriverSecrets>('logistics.reveal-carrier-driver.v1')
/** Dış şoför ekranında başka modüllerin paneli. */
export const CarrierDriverPanel = definePanelSlot<{ readonly carrierDriverId: string }>(
  'logistics.carrier-driver-panel'
)
