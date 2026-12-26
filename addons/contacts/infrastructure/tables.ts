import type { RegisterContext } from '@atlas/sdk'
import type {
  AddressRow,
  BankAccountRow,
  ConsentRow,
  ContactsTables,
  GroupRow,
  MergeLogRow,
  PartnerRow,
  PartnerSegmentRow,
  PersonRow,
  SettingsRow,
} from '../application/rows.ts'
import type { SegmentRow } from '../application/segment.ts'
// atlas:row-imports

export function contactsTables(data: RegisterContext['data']): ContactsTables {
  return {
    partners: data.table<PartnerRow>('contacts_partners', { sealed: { national_id: { index: 'national_id_index' } } }),
    addresses: data.table<AddressRow>('contacts_addresses'),
    people: data.table<PersonRow>('contacts_people'),
    bankAccounts: data.table<BankAccountRow>('contacts_bank_accounts', { sealed: { iban: {}, account_no: {} } }),
    groups: data.table<GroupRow>('contacts_groups'),
    settings: data.table<SettingsRow>('contacts_settings'),
    mergeLog: data.table<MergeLogRow>('contacts_merge_log', { sealed: { snapshot: {} } }),
    segments: data.table<SegmentRow>('contacts_segments'),
    partnerSegments: data.table<PartnerSegmentRow>('contacts_partner_segments'),
    consents: data.table<ConsentRow>('contacts_consents'),
    // atlas:tables
  }
}
