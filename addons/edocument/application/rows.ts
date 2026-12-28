/** Tablo satırları (infrastructure/migrations). */
import type { TableRow } from '@atlas/sdk'
import type { DocumentType, InvoiceProfile, Kind, Profile, Status } from '../domain/document.ts'

export interface DocumentRow extends TableRow {
  id: string
  company_id: string
  kind: Kind
  profile: Profile
  invoice_type: DocumentType
  source_module: string
  source_type: string
  source_id: string
  source_kind: string
  /** Transfer numarası; faturada boş */
  source_no: string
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
  resolved_at: string
  resolution_note: string
  emailed_at: string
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
  is_eirsaliye: number
  eirsaliye_since: string
  eirsaliye_aliases: string
  /** e-İrsaliye kullanıcılığı hiç sorulmadıysa boş */
  eirsaliye_checked_at: string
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
  eirsaliye_since: string
  inbox_user_ids: string
  inbox_synced_at: string
  inbox_error: string
  default_profile: InvoiceProfile
  earsiv_delivery: 'electronic' | 'paper'
  auto_send: number
  taxpayer_cache_hours: number
  sender_city: string
  sender_district: string
  version: number
  updated_at: string
}
export interface InboxRow extends TableRow {
  id: string
  company_id: string
  kind: 'efatura' | 'eirsaliye'
  uuid: string
  document_no: string
  profile: string
  document_type: string
  sender_vkn: string
  sender_name: string
  issue_date: string
  currency_code: string
  total: string
  status: 'new' | 'converted' | 'ignored'
  response: '' | 'accepted' | 'rejected'
  response_state: '' | 'waiting' | 'queued' | 'sent' | 'failed' | 'expired'
  response_reason: string
  response_lines: string
  response_deadline: string
  response_error: string
  responded_at: string
  responded_by: string | null
  retry_count: number
  reminded: number
  target_type: '' | 'bill' | 'receipt'
  target_id: string
  target_no: string
  provider_code: string
  provider_environment: 'test' | 'live'
  provider_ref: string
  received_at: string
  version: number
  created_at: string
  updated_at: string
}
export interface InboxContentRow extends TableRow {
  /** Gelen belgenin kimliği */
  id: string
  company_id: string
  xml: string
}
export interface ItemMatchRow extends TableRow {
  id: string
  company_id: string
  partner_id: string
  item_key: string
  variant_id: string
  updated_at: string
}
