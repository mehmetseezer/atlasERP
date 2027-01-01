/** Nakliyeciler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Tür seçenekleri */
export const CarrierKindOptions = translated([
  { value: 'company', label: 'Nakliye firması' },
  { value: 'owner', label: 'Kendi aracıyla çalışan şoför' },
] as const)
export type CarrierKind = (typeof CarrierKindOptions)[number]['value']

/** Yetki belgesi seçenekleri */
export const CarrierLicenceOptions = translated([
  { value: 'K1', label: 'K1 (yurt içi eşya)' },
  { value: 'K3', label: 'K3 (ev ve büro eşyası)' },
  { value: 'L1', label: 'L1 (lojistik)' },
  { value: 'L2', label: 'L2 (lojistik)' },
  { value: 'TIO', label: 'TİO (taşıma işleri organizatörü)' },
  { value: 'C2', label: 'C2' },
  { value: 'C1', label: 'C1 (yalnızca kendi yükü)' },
  { value: 'K2', label: 'K2 (yalnızca kendi yükü)' },
  { value: 'none', label: 'Yok' },
] as const)
export type CarrierLicence = (typeof CarrierLicenceOptions)[number]['value']

export interface CarrierDto {
  readonly id: string
  readonly partnerId: string
  readonly name: string
  readonly kind: CarrierKind
  readonly licence: CarrierLicence | null
  readonly licenceNo: string
  readonly contactName: string
  readonly phone: string
  readonly regions: string
  readonly active: boolean
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface CarrierInput {
  readonly partnerId: string
  readonly name: string
  readonly kind: CarrierKind
  readonly licence?: CarrierLicence
  readonly licenceNo?: string
  readonly contactName?: string
  readonly phone?: string
  readonly regions?: string
  readonly active?: boolean
  readonly notes?: string
}

/** İzin: logistics.carrier.read */
export const ListCarriers = defineQuery<Record<string, never>, CarrierDto[]>('logistics.list-carriers.v1')
/** İzin: logistics.carrier.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageCarriers = defineQuery<{ readonly grid: PageRequest }, PageResult<CarrierDto>>('logistics.page-carriers.v1')
/** İzin: logistics.carrier.read */
export const GetCarrier = defineQuery<{ readonly id: string }, CarrierDto>('logistics.get-carrier.v1')
/** İzin: logistics.carrier.create */
export const CreateCarrier = defineCommand<CarrierInput, CarrierDto>('logistics.create-carrier.v1')
/** İzin: logistics.carrier.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateCarrier = defineCommand<
  CarrierInput & { readonly id: string; readonly version: number },
  CarrierDto
>('logistics.update-carrier.v1')
/** İzin: logistics.carrier.delete */
export const DeleteCarrier = defineCommand<{ readonly id: string }, void>('logistics.delete-carrier.v1')
/** İzin: logistics.carrier.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListCarrierLinkChoices = defineQuery<
  { readonly source: 'contactsPartner' },
  Array<{ readonly value: string; readonly label: string }>
>('logistics.list-carrier-link-choices.v1')
/** Nakliyeci ekranında başka modüllerin paneli. */
export const CarrierPanel = definePanelSlot<{ readonly carrierId: string }>(
  'logistics.carrier-panel'
)
export interface CarrierTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: logistics.carrier.read. Kaydın geçmişi, en yeni önce. */
export const GetCarrierTimeline = defineQuery<{ readonly id: string }, CarrierTimelineItem[]>('logistics.get-carrier-timeline.v1')
