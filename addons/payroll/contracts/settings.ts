/** Bordro ayarları (üreten: atlas make:settings). İzin: payroll.settings.manage */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Eksik günde ay kaç gün sayılır seçenekleri */
export const PayrollSettingsDayBasisOptions = translated([
  { value: 'fixed', label: '30 gün' },
  { value: 'calendar', label: 'Ayın takvim günü' },
] as const)
export type PayrollSettingsDayBasis = (typeof PayrollSettingsDayBasisOptions)[number]['value']

export interface PayrollSettingsDto {
  /** Eksik günde ay kaç gün sayılır */
  readonly dayBasis: PayrollSettingsDayBasis
  /** Raporun ilk iki gününü işveren öder */
  readonly paySickDays: boolean
  /** Aylık çalışma saati (saat ücreti için) */
  readonly monthlyHours: number
  /** Ödeme günü (izleyen ayın günü; 0 ayın son günü) */
  readonly paymentDay: number
  /** Sabah hatırlatmalarını alan kullanıcı */
  readonly responsibleUserId: string | null
  /** BES kesintisinin ödeneceği emeklilik şirketi; boşsa ödeme talebi açılmaz */
  readonly pensionProvider: string
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}

/** İzin: payroll.settings.manage. Hatırlatmaları alabilecek kullanıcılar. */
export const ListPayrollUsers = defineQuery<Record<string, never>, ReadonlyArray<{ readonly value: string; readonly label: string }>>('payroll.list-users.v1')
export const GetPayrollSettings = defineQuery<Record<string, never>, PayrollSettingsDto>('payroll.get-settings.v1')
/** Bütün alanlar birlikte yazılır; eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdatePayrollSettings = defineCommand<
  Partial<{ [K in keyof PayrollSettingsDto]: NonNullable<PayrollSettingsDto[K]> }> & { readonly version: number },
  PayrollSettingsDto
>('payroll.update-settings.v1')
