/** e-Belge ayarları, seriler, entegratör ve mükellef sorgusu sözleşmeleri. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { DocumentKindDto, InvoiceProfileDto } from './documents.ts'

export interface EDocumentSettingsDto {
  /** e-Fatura kullanımına başlama tarihi; boşsa kapalı */
  readonly efaturaSince: string
  readonly earsivSince: string
  readonly defaultProfile: InvoiceProfileDto
  readonly earsivDelivery: 'electronic' | 'paper'
  /** Fatura kesinleşince hemen gönder; değilse belge kuyrukta elle gönderilmeyi bekler */
  readonly autoSend: boolean
  readonly taxpayerCacheHours: number
  readonly senderCity: string
  readonly senderDistrict: string
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}
/** İzin: edocument.settings.manage */
export const GetEDocumentSettings = defineQuery<Record<string, never>, EDocumentSettingsDto>(
  'edocument.get-settings.v1'
)
/** Verilmeyen alan değişmez. */
export const UpdateEDocumentSettings = defineCommand<
  Partial<Omit<EDocumentSettingsDto, 'version'>> & { readonly version: number },
  EDocumentSettingsDto
>('edocument.update-settings.v1')

export interface SeriesDto {
  readonly id: string
  readonly kind: DocumentKindDto
  /** 3 karakter */
  readonly prefix: string
  readonly year: number
  readonly nextNo: number
  /** Sıradaki belge numarası: "ABC2026000000001" */
  readonly preview: string
  readonly isDefault: boolean
  /** Bu seri ve yılda belge var; silinemez */
  readonly isUsed: boolean
}
export interface SeriesInput {
  readonly kind: DocumentKindDto
  readonly prefix: string
  /** Boşsa bu yıl */
  readonly year?: number
  /** Eski sistemden devam ediliyorsa sıradaki numara; boşsa 1 */
  readonly nextNo?: number
}
/** İzin: edocument.settings.manage */
export const ListSeries = defineQuery<Record<string, never>, SeriesDto[]>('edocument.list-series.v1')
export const CreateSeries = defineCommand<SeriesInput, SeriesDto>('edocument.create-series.v1')
/** Türün varsayılan serisi yapar; bütün yılları için geçerlidir. */
export const SetDefaultSeries = defineCommand<{ readonly id: string }, SeriesDto>('edocument.set-default-series.v1')
/** Yalnızca hiç kullanılmamış seri silinir. */
export const DeleteSeries = defineCommand<{ readonly id: string }, void>('edocument.delete-series.v1')

export interface ProviderSettingsDto {
  readonly providerCode: string
  readonly environment: 'test' | 'live'
  /** Şirketin gönderici birim etiketi (GB) */
  readonly senderAlias: string
  readonly version: number
  readonly available: ReadonlyArray<{ readonly code: string; readonly name: string; readonly description: string }>
}
/** İzin: edocument.provider.manage */
export const GetProviderSettings = defineQuery<Record<string, never>, ProviderSettingsDto>(
  'edocument.get-provider-settings.v1'
)
export const UpdateProviderSettings = defineCommand<
  {
    readonly providerCode: string
    readonly environment: 'test' | 'live'
    readonly senderAlias?: string
    readonly version: number
  },
  ProviderSettingsDto
>('edocument.update-provider-settings.v1')

export interface TaxpayerDto {
  readonly vkn: string
  readonly title: string
  readonly isEInvoiceUser: boolean
  readonly efaturaSince: string
  /** Alıcı posta kutusu etiketleri (PK) */
  readonly aliases: readonly string[]
  /** Alıcıya özel senaryo; boşsa şirket varsayılanı */
  readonly profile: InvoiceProfileDto | ''
  /** Boşsa henüz sorgulanmadı */
  readonly checkedAt: string
}
/** İzin: edocument.taxpayer.query */
export const ListTaxpayers = defineQuery<Record<string, never>, TaxpayerDto[]>('edocument.list-taxpayers.v1')
export const GetTaxpayer = defineQuery<{ readonly vkn: string }, TaxpayerDto | null>('edocument.get-taxpayer.v1')
/** Entegratörden sorgu ağ çağrısı olduğu için kuyruğa alınır; sonuç birkaç saniye içinde önbelleğe yazılır. */
export const RequestTaxpayerCheck = defineCommand<{ readonly vkn: string }, void>('edocument.request-taxpayer-check.v1')
export const SetTaxpayerProfile = defineCommand<
  { readonly vkn: string; readonly profile: InvoiceProfileDto | '' },
  TaxpayerDto
>('edocument.set-taxpayer-profile.v1')
/** Bilgi amaçlı: alıcı e-Fatura kullanıcısı mı; henüz sorgulanmadıysa null. Herkese açık. */
export const IsEInvoiceUser = defineQuery<{ readonly vkn: string }, boolean | null>('edocument.is-einvoice-user.v1')
