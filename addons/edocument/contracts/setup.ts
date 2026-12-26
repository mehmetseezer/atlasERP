/** e-Belge ayarları, seriler, entegratör ve mükellef sorgusu sözleşmeleri. */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'
import type { DocumentKindDto, InvoiceProfileDto } from './documents.ts'
import type { ProviderEnvironment, ProviderField } from './integrator.ts'

export interface EDocumentSettingsDto {
  /** e-Fatura kullanımına başlama tarihi; boşsa kapalı */
  readonly efaturaSince: string
  readonly earsivSince: string
  /** e-İrsaliye kullanımına başlama tarihi; boşsa kapalı. Önce serisi tanımlanır. */
  readonly eirsaliyeSince: string
  readonly defaultProfile: InvoiceProfileDto
  readonly earsivDelivery: 'electronic' | 'paper'
  /** Fatura kesinleşince hemen gönder; değilse belge kuyrukta elle gönderilmeyi bekler */
  readonly autoSend: boolean
  readonly taxpayerCacheHours: number
  readonly senderCity: string
  readonly senderDistrict: string
  /** Gelen belge, yanıt süresi ve gönderilemeyen yanıt bildirimlerinin alıcıları */
  readonly inboxUserIds: readonly string[]
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}
/** İzin: edocument.settings.manage */
export const GetEDocumentSettings = defineQuery<Record<string, never>, EDocumentSettingsDto>(
  'edocument.get-settings.v1'
)
/** Bildirim alıcısı seçilebilecek kullanıcılar. İzin: edocument.settings.manage */
export const ListInboxUsers = defineQuery<Record<string, never>, ReadonlyArray<{ readonly id: string; readonly name: string }>>(
  'edocument.list-inbox-users.v1'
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

export interface ProviderFieldDto {
  readonly key: string
  readonly label: string
  readonly type: ProviderField['type']
  readonly required: boolean
  readonly hint: string
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>
  /** Şifrede her zaman boş */
  readonly value: string
  /** Kayıtlı değer var */
  readonly isSet: boolean
}
/** Bir entegratörün bir ortamdaki bağlantısı */
export interface ProviderConnectionDto {
  readonly providerCode: string
  readonly environment: ProviderEnvironment
  readonly name: string
  readonly description: string
  /** Yeni belgeler bu bağlantıdan gider */
  readonly isActive: boolean
  /** Şirketin gönderici birim etiketi (GB) */
  readonly senderAlias: string
  readonly fields: readonly ProviderFieldDto[]
  /** Son bağlantı sınaması; boşsa ayar kaydedildiğinden beri sınanmadı */
  readonly test: {
    readonly status: '' | 'running' | 'ok' | 'failed'
    readonly message: string
    readonly at: string
  }
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}
export interface ProviderSettingsDto {
  /** Modülü kaldırılmış entegratör etkin kalmış olabilir; o zaman `connections` içinde yoktur. */
  readonly active: { readonly providerCode: string; readonly environment: ProviderEnvironment }
  readonly connections: readonly ProviderConnectionDto[]
}
/** İzin: edocument.provider.manage */
export const GetProviderSettings = defineQuery<Record<string, never>, ProviderSettingsDto>(
  'edocument.get-provider-settings.v1'
)
/** Verilmeyen alan ve boş bırakılan şifre değişmez. */
export const UpdateProviderSettings = defineCommand<
  {
    readonly providerCode: string
    readonly environment: ProviderEnvironment
    readonly senderAlias?: string
    /** Alan adı → değer; alanları entegratör belirler (`EDocumentProvider.fields`) */
    readonly settings?: Readonly<Record<string, string>>
    /** Yeni belgeler bundan sonra bu bağlantıdan gider */
    readonly activate?: boolean
    readonly version: number
  },
  ProviderSettingsDto
>('edocument.update-provider-settings.v1')
/** Kuyruğa alınır; sonuç birkaç saniye içinde bağlantının `test` alanına yazılır. */
export const TestProviderConnection = defineCommand<
  { readonly providerCode: string; readonly environment: ProviderEnvironment },
  void
>('edocument.test-provider-connection.v1')

export interface TaxpayerDto {
  readonly id: string
  readonly vkn: string
  readonly title: string
  readonly isEInvoiceUser: boolean
  readonly efaturaSince: string
  /** Sorgulanmadıysa ya da entegratör bildirmiyorsa null */
  readonly isDespatchUser: boolean | null
  /** Alıcı posta kutusu etiketleri (PK) */
  readonly aliases: readonly string[]
  /** Alıcıya özel senaryo; boşsa şirket varsayılanı */
  readonly profile: InvoiceProfileDto | ''
  /** Boşsa henüz sorgulanmadı */
  readonly checkedAt: string
}
/** İzin: edocument.taxpayer.query */
export const ListTaxpayers = defineQuery<Record<string, never>, TaxpayerDto[]>('edocument.list-taxpayers.v1')
/** İzin `ListTaxpayers` gibi. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageTaxpayers = defineQuery<{ readonly grid: PageRequest }, PageResult<TaxpayerDto>>('edocument.page-taxpayers.v1')
export const GetTaxpayer = defineQuery<{ readonly vkn: string } | { readonly id: string }, TaxpayerDto | null>('edocument.get-taxpayer.v1')
/** İzin `ListTaxpayers` gibi. Carinin e-belgede kullanılan VKN ya da TCKN'si; yoksa boş. */
export const GetPartnerTaxId = defineQuery<{ readonly partnerId: string }, string>('edocument.get-partner-tax-id.v1')
/** Entegratörden sorgu ağ çağrısı olduğu için kuyruğa alınır; sonuç birkaç saniye içinde önbelleğe yazılır. */
export const RequestTaxpayerCheck = defineCommand<{ readonly vkn: string }, { readonly id: string }>('edocument.request-taxpayer-check.v1')
export const SetTaxpayerProfile = defineCommand<
  { readonly vkn: string; readonly profile: InvoiceProfileDto | '' },
  TaxpayerDto
>('edocument.set-taxpayer-profile.v1')
/** Bilgi amaçlı: alıcı e-Fatura kullanıcısı mı; henüz sorgulanmadıysa null. Herkese açık. */
export const IsEInvoiceUser = defineQuery<{ readonly vkn: string }, boolean | null>('edocument.is-einvoice-user.v1')
