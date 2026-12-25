/** Tablo satırları (infrastructure/migrations). */
import type { TableRow } from '@atlas/sdk'
import type { InvoiceProfile, Kind, Profile, Status, UblInvoiceType } from '../domain/document.ts'

export interface DocumentRow extends TableRow {
  id: string
  company_id: string
  kind: Kind
  profile: Profile
  invoice_type: UblInvoiceType
  source_module: string
  source_type: string
  source_id: string
  source_kind: string
  document_no: string
  uuid: string
  partner_id: string
  receiver_name: string
  receiver_vkn: string
  receiver_alias: string
  issue_date: string
  issue_time: string
  currency_code: string
  total: string
  status: Status
  status_detail: string
  /** Gönderimde yazılır; durum ve iptal, belgeyi gönderen entegratörden sorulur */
  provider_code: string
  provider_environment: 'test' | 'live'
  provider_ref: string
  delivery_method: 'electronic' | 'paper'
  sent_at: string
  responded_at: string
  response: '' | 'accepted' | 'rejected'
  response_reason: string
  retry_count: number
  created_by: string | null
  version: number
  created_at: string
  updated_at: string
}
/** Finans faturası olmayan perakende satışın belge verisi; kimliği belgeninkidir. */
export interface RetailSaleRow extends TableRow {
  id: string
  company_id: string
  /** `RetailSale` JSON'u; alıcının TCKN'sini taşıdığı için şifreli */
  payload: string
  /** Satış iptal edildi */
  cancelled: number
}
export interface ContentRow extends TableRow {
  /** Belgenin kimliği */
  id: string
  company_id: string
  xml: string
  updated_at: string
}
export interface StatusLogRow extends TableRow {
  id: string
  company_id: string
  document_id: string
  at: string
  status: Status
  code: string
  message: string
}
export interface SeriesRow extends TableRow {
  id: string
  company_id: string
  kind: Kind
  prefix: string
  year: number
  start_no: number
  next_no: number
  is_default: number
  version: number
  created_at: string
  updated_at: string
}
export interface TaxpayerRow extends TableRow {
  id: string
  company_id: string
  vkn: string
  title: string
  aliases: string
  is_efatura: number
  efatura_since: string
  profile: InvoiceProfile | ''
  checked_at: string
  updated_at: string
}
export interface ProviderRow extends TableRow {
  id: string
  company_id: string
  provider_code: string
  environment: 'test' | 'live'
  settings: string
  credentials_ref: string
  sender_alias: string
  is_active: number
  test_status: '' | 'running' | 'ok' | 'failed'
  test_message: string
  tested_at: string
  version: number
  updated_at: string
}
export interface SettingsRow extends TableRow {
  id: string
  company_id: string
  efatura_since: string
  earsiv_since: string
  default_profile: InvoiceProfile
  earsiv_delivery: 'electronic' | 'paper'
  auto_send: number
  taxpayer_cache_hours: number
  sender_city: string
  sender_district: string
  version: number
  updated_at: string
}
