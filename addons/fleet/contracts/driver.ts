/** Sürücüler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Ehliyet sınıfı seçenekleri */
export const DriverLicenseClassOptions = translated([
  { value: 'M', label: 'M' },
  { value: 'A1', label: 'A1' },
  { value: 'A2', label: 'A2' },
  { value: 'A', label: 'A' },
  { value: 'B1', label: 'B1' },
  { value: 'B', label: 'B' },
  { value: 'BE', label: 'BE' },
  { value: 'C1', label: 'C1' },
  { value: 'C1E', label: 'C1E' },
  { value: 'C', label: 'C' },
  { value: 'CE', label: 'CE' },
  { value: 'D1', label: 'D1' },
  { value: 'D1E', label: 'D1E' },
  { value: 'D', label: 'D' },
  { value: 'DE', label: 'DE' },
  { value: 'F', label: 'F' },
  { value: 'G', label: 'G' },
] as const)
export type DriverLicenseClass = (typeof DriverLicenseClassOptions)[number]['value']

export interface DriverDto {
  readonly id: string
  readonly name: string
  readonly employeeId: string
  readonly userId: string | null
  readonly phone: string
  readonly licenseClass: DriverLicenseClass | null
  readonly licenseValidTo: string | null
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface DriverInput {
  readonly name: string
  readonly employeeId?: string
  readonly userId?: string
  readonly phone?: string
  readonly licenseClass?: DriverLicenseClass
  readonly licenseValidTo?: string
  readonly active?: boolean
}

/** İzin: fleet.driver.read */
export const ListDrivers = defineQuery<Record<string, never>, DriverDto[]>('fleet.list-drivers.v1')
/** İzin: fleet.driver.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageDrivers = defineQuery<{ readonly grid: PageRequest }, PageResult<DriverDto>>('fleet.page-drivers.v1')
/** İzin: fleet.driver.read */
export const GetDriver = defineQuery<{ readonly id: string }, DriverDto>('fleet.get-driver.v1')
/** İzin: fleet.driver.create */
export const CreateDriver = defineCommand<DriverInput, DriverDto>('fleet.create-driver.v1')
/** İzin: fleet.driver.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateDriver = defineCommand<
  DriverInput & { readonly id: string; readonly version: number },
  DriverDto
>('fleet.update-driver.v1')
/** İzin: fleet.driver.delete */
export const DeleteDriver = defineCommand<{ readonly id: string }, void>('fleet.delete-driver.v1')
/** İzin: fleet.driver.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListDriverLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('fleet.list-driver-link-choices.v1')
/** Sürücü ekranında başka modüllerin paneli. */
export const DriverPanel = definePanelSlot<{ readonly driverId: string }>(
  'fleet.driver-panel'
)
