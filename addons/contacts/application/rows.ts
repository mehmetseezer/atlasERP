/** Tablo satırları (infrastructure/migrations/0001). */
import type { ScopedTable } from '@atlas/sdk'
import type { ConsentChannelDto, ConsentTypeDto } from '../contracts/consents.ts'
import type { SegmentRow } from './segment.ts'

export type PartnerRow = {
  id: string
  company_id: string
  code: string
  kind: string
  name: string
  short_name: string
  tax_number: string
  national_id: string
  tax_office_id: string | null
  foreign_tax_id: string
  country_code: string
  is_customer: number
  is_supplier: number
  is_prospect: number
  group_id: string | null
  sales_rep_user_id: string | null
  currency_code: string | null
  payment_term_customer_id: string | null
  payment_term_supplier_id: string | null
  incoterm: string | null
  credit_limit: string | null
  credit_limit_currency: string | null
  risk_status: string
  blocked_reason: string
  email: string
  phone: string
  website: string
  mersis_no: string
  notes: string
  is_designated_buyer: number
  is_active: number
  /** Birleştirildiyse kalan kart (0003) */
  merged_into_id?: string | null
  /** KVKK anonimleştirme zamanı (0003) */
  anonymized_at?: string | null
  version: number
  created_at: string
  updated_at: string
}

export type MergeLogRow = {
  id: string
  company_id: string
  kept_partner_id: string
  merged_partner_id: string
  merged_by: string
  merged_at: string
  snapshot: string
}

export type SettingsRow = {
  id: string
  company_id: string
  require_phone: number
  require_email: number
  duplicate_by_name: number
  duplicate_by_phone: number
  duplicate_by_email: number
  default_credit_limit: string | null
  default_credit_currency: string | null
  risk_behavior: string
  /** Virgülle ayrılmış kullanıcı kimlikleri */
  risk_notify_user_ids: string
  duplicate_owner_user_id: string | null
  version: number
  updated_at: string
}

export type AddressRow = {
  id: string
  company_id: string
  partner_id: string
  type: string
  name: string
  line1: string
  line2: string
  district_id: string | null
  city_code: string | null
  postal_code: string
  country_code: string
  is_default: number
  delivery_notes: string
  created_at: string
  updated_at: string
}

export type PersonRow = {
  id: string
  company_id: string
  partner_id: string
  name: string
  title: string
  department: string
  email: string
  phone: string
  mobile: string
  is_primary: number
  roles: string
  created_at: string
  updated_at: string
}

export type BankAccountRow = {
  id: string
  company_id: string
  partner_id: string
  bank_id: string | null
  branch_name: string
  iban: string
  account_no: string
  currency_code: string
  is_default: number
  created_at: string
  updated_at: string
}

export type GroupRow = {
  id: string
  company_id: string
  code: string
  name: string
  parent_id: string | null
  version: number
  created_at: string
  updated_at: string
}

export type PartnerSegmentRow = {
  id: string
  company_id: string
  partner_id: string
  segment_id: string
}

export type ConsentRow = {
  id: string
  company_id: string
  partner_id: string
  person_id: string | null
  type: ConsentTypeDto
  granted: number
  granted_at: string
  channel: ConsentChannelDto
  note: string
  document_file_id: string | null
  document_name: string
  created_by: string | null
  created_at: string
}

export interface ContactsTables {
  partners: ScopedTable<PartnerRow>
  addresses: ScopedTable<AddressRow>
  people: ScopedTable<PersonRow>
  bankAccounts: ScopedTable<BankAccountRow>
  groups: ScopedTable<GroupRow>
  settings: ScopedTable<SettingsRow>
  mergeLog: ScopedTable<MergeLogRow>
  segments: ScopedTable<SegmentRow>
  partnerSegments: ScopedTable<PartnerSegmentRow>
  consents: ScopedTable<ConsentRow>
  // atlas:table-types
}
