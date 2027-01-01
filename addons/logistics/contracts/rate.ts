/** Hat fiyatları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Araç seçenekleri */
export const RateBodyOptions = translated([
  { value: 'van', label: 'Panelvan' },
  { value: 'pickup', label: 'Kamyonet' },
  { value: 'truck', label: 'Kamyon (6, 10 teker)' },
  { value: 'long_truck', label: 'Kırkayak' },
  { value: 'semi', label: 'Tır (çekici ve dorse)' },
  { value: 'lowbed', label: 'Lowbed' },
  { value: 'other', label: 'Diğer' },
] as const)
export type RateBody = (typeof RateBodyOptions)[number]['value']

/** Fiyat neye göre seçenekleri */
export const RateBasisOptions = translated([
  { value: 'trip', label: 'Sefer başına' },
  { value: 'ton', label: 'Ton başına' },
  { value: 'pallet', label: 'Palet başına' },
] as const)
export type RateBasis = (typeof RateBasisOptions)[number]['value']

export interface RateDto {
  readonly id: string
  readonly customerId: string
  readonly loadPlace: string
  readonly unloadPlace: string
  readonly body: RateBody | null
  readonly basis: RateBasis
  readonly price: string
  readonly validFrom: string
  readonly validTo: string | null
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface RateInput {
  readonly customerId: string
  readonly loadPlace: string
  readonly unloadPlace: string
  readonly body?: RateBody
  readonly basis: RateBasis
  readonly price: string
  readonly validFrom: string
  readonly validTo?: string
  readonly notes?: string
}

/** İzin: logistics.rate.read */
export const ListRates = defineQuery<Record<string, never>, RateDto[]>('logistics.list-rates.v1')
/** İzin: logistics.rate.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageRates = defineQuery<{ readonly grid: PageRequest }, PageResult<RateDto>>('logistics.page-rates.v1')
/** İzin: logistics.rate.read */
export const GetRate = defineQuery<{ readonly id: string }, RateDto>('logistics.get-rate.v1')
/** İzin: logistics.rate.create */
export const CreateRate = defineCommand<RateInput, RateDto>('logistics.create-rate.v1')
/** İzin: logistics.rate.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateRate = defineCommand<
  RateInput & { readonly id: string; readonly version: number },
  RateDto
>('logistics.update-rate.v1')
/** İzin: logistics.rate.delete */
export const DeleteRate = defineCommand<{ readonly id: string }, void>('logistics.delete-rate.v1')
/** İzin: logistics.rate.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListRateLinkChoices = defineQuery<
  { readonly source: 'contactsPartner' },
  Array<{ readonly value: string; readonly label: string }>
>('logistics.list-rate-link-choices.v1')
