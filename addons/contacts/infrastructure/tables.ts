import type { RegisterContext } from '@atlas/sdk'
import type {
  AddressRow,
  BankAccountRow,
  ContactsTables,
  GroupRow,
  MergeLogRow,
  PartnerRow,
  PersonRow,
  SettingsRow,
} from '../application/rows.ts'
// atlas:row-imports

export function contactsTables(data: RegisterContext['data']): ContactsTables {
  return {
    partners: data.table<PartnerRow>('contacts_partners'),
    addresses: data.table<AddressRow>('contacts_addresses'),
    people: data.table<PersonRow>('contacts_people'),
    bankAccounts: data.table<BankAccountRow>('contacts_bank_accounts'),
    groups: data.table<GroupRow>('contacts_groups'),
    settings: data.table<SettingsRow>('contacts_settings'),
    mergeLog: data.table<MergeLogRow>('contacts_merge_log'),
    // atlas:tables
  }
}
