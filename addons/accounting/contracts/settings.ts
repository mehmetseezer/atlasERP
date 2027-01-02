/** Muhasebe parametreleri (Modül Kitapçığı accounting, "Ayarlar"). İzin: accounting.settings.manage */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface AccountingSettingsDto {
  /** Bu tutar (TRY) ve üstündeki elle girilen fiş onayla kesinleşir; boşsa onay aranmaz */
  readonly approvalThreshold: string
  /** KDV mahsubunda ödenecek ve devreden farkın yazıldığı hesaplar */
  readonly vatPayableAccountCode: string
  readonly vatCarriedAccountCode: string
  /** Yıl sonunda önerilen vergi karşılığının yüzdesi, ör. `25`; boşsa karşılık önerilmez */
  readonly taxRate: string
  /** Vergi takviminin dayandığı mükellefiyet (ADR-0082) */
  readonly taxpayerType: 'corporate' | 'income'
  readonly withholdingFrequency: 'monthly' | 'quarterly'
  readonly eLedger: 'none' | 'monthly' | 'quarterly'
  /** Takvimin ilk ayı (YYYY-AA); boşsa takvim başlatılmamıştır */
  readonly taxTrackingStart: string
  /** Son günden kaç gün önce hatırlatılacağı; 0 ise yalnızca geciken bildirilir */
  readonly taxNoticeDays: number
  /** Hatırlatmaların gideceği kişi; boşsa bildirim gitmez */
  readonly responsibleUserId: string
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}
export const GetAccountingSettings = defineQuery<Record<string, never>, AccountingSettingsDto>(
  'accounting.get-settings.v1'
)
/** Ayar ekranının seçim listeleri */
export const GetSettingsLookups = defineQuery<Record<string, never>, { readonly users: ReadonlyArray<{ readonly id: string; readonly name: string }> }>('accounting.get-settings-lookups.v1')
/** Verilmeyen alan değişmez. */
export const UpdateAccountingSettings = defineCommand<
  Partial<Omit<AccountingSettingsDto, 'version'>> & { readonly version: number },
  AccountingSettingsDto
>('accounting.update-settings.v1')
