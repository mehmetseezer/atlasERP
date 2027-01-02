/** İnsan kaynakları ayarları (üreten: atlas make:settings). İzin: hr.settings.manage */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface HrSettingsDto {
  /** Cumartesi iş günüdür (izinden düşer) */
  readonly saturdayWorkday: boolean
  /** Pazar iş günüdür (izinden düşer) */
  readonly sundayWorkday: boolean
  /** Bakiye yetmezse avans yıllık izne izin ver */
  readonly allowAdvance: boolean
  /** Deneme süresi (ay) */
  readonly probationMonths: number
  /** Kıdem hak edişinin hesaplanacağı ilk tarih */
  readonly accrualFrom: string | null
  /** Masrafın ödeneceği gün (onaydan sonra) */
  readonly expensePaymentDays: number
  /** Bu tarihten sonraki giriş, çıkış ve raporların SGK bildirimi izlenir; boşsa izlenmez */
  readonly sgkTrackingFrom: string | null
  /** İnşaat, balıkçılık ve tarım: giriş aynı gün bildirilebilir */
  readonly sgkSameDay: boolean
  /** Sabah hatırlatmalarını alan kullanıcı */
  readonly responsibleUserId: string | null
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}

export const GetHrSettings = defineQuery<Record<string, never>, HrSettingsDto>('hr.get-settings.v1')
/** Bütün alanlar birlikte yazılır; eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateHrSettings = defineCommand<
  Partial<{ [K in keyof HrSettingsDto]: NonNullable<HrSettingsDto[K]> }> & { readonly version: number },
  HrSettingsDto
>('hr.update-settings.v1')
