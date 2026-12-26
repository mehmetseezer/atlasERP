import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide "Sistem yönetimi" (PDF Base "Ekranlar ve menü"). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'admin',
    label: 'Sistem yönetimi',
    icon: 'svg:base',
    route: 'workspace.index',
    order: 1000,
    children: [
      {
        id: 'admin.access',
        label: 'Kullanıcılar ve yetki',
        icon: 'ti ti-users',
        route: 'users.index',
        children: [
          {
            id: 'admin.users',
            label: 'Kullanıcılar',
            icon: 'ti ti-users',
            route: 'users.index',
          },
          {
            id: 'admin.roles',
            label: 'Roller',
            icon: 'ti ti-shield',
            route: 'roles.index',
          },
          { id: 'admin.user-access', label: 'Yetki yönetimi', icon: 'ti ti-shield-check', route: 'access.index' },
        ],
      },
      {
        id: 'admin.org',
        label: 'Kuruluş',
        icon: 'ti ti-building',
        route: 'companies.index',
        children: [
          {
            id: 'admin.companies',
            label: 'Şirketler',
            icon: 'ti ti-building',
            route: 'companies.index',
          },
        ],
      },
      {
        id: 'admin.master',
        label: 'Genel ana veri',
        icon: 'ti ti-database',
        route: 'geo.index',
        children: [
          { id: 'admin.geo', label: 'Ülkeler ve iller', icon: 'ti ti-map', route: 'geo.index' },
          {
            id: 'admin.tax-offices',
            label: 'Vergi daireleri',
            icon: 'ti ti-building-bank',
            route: 'tax-offices.index',
          },
          { id: 'admin.banks', label: 'Bankalar', icon: 'ti ti-building-bank', route: 'banks.index' },
          { id: 'admin.uoms', label: 'Ölçü birimleri', icon: 'ti ti-ruler', route: 'uoms.index' },
        ],
      },
      {
        id: 'admin.finance',
        label: 'Finansal ana veri',
        icon: 'ti ti-coins',
        route: 'currencies.index',
        children: [
          { id: 'admin.currencies', label: 'Para birimleri', icon: 'ti ti-coins', route: 'currencies.index' },
          {
            id: 'admin.currency-rates',
            label: 'Döviz kurları',
            icon: 'ti ti-arrows-exchange',
            route: 'currency-rates.index',
          },
          { id: 'admin.taxes', label: 'Vergiler', icon: 'ti ti-receipt-tax', route: 'taxes.index' },
          {
            id: 'admin.payment-terms',
            label: 'Ödeme koşulları',
            icon: 'ti ti-calendar-due',
            route: 'payment-terms.index',
          },
          { id: 'admin.incoterms', label: 'Teslim koşulları', icon: 'ti ti-truck', route: 'incoterms.index' },
        ],
      },
      {
        id: 'admin.approval',
        label: 'Onay',
        icon: 'ti ti-clipboard-check',
        route: 'approvals.index',
        children: [
          { id: 'admin.approvals', label: 'Onay talepleri', icon: 'ti ti-clipboard-check', route: 'approvals.index' },
          { id: 'admin.approval-rules', label: 'Onay kuralları', icon: 'ti ti-flow', route: 'approval-rules.index' },
          { id: 'admin.delegations', label: 'Vekâletler', icon: 'ti ti-share', route: 'delegations.index' },
        ],
      },
      {
        id: 'admin.setup',
        label: 'Kurulum',
        icon: 'ti ti-adjustments',
        route: 'settings.index',
        children: [
          { id: 'admin.sequences', label: 'Numara serileri', icon: 'ti ti-list-numbers', route: 'sequences.index' },
          { id: 'admin.settings', label: 'Şirket ayarları', icon: 'ti ti-adjustments', route: 'settings.index' },
          { id: 'admin.custom-fields', label: 'Özel alanlar', icon: 'ti ti-forms', route: 'custom-fields.index' },
          { id: 'admin.modules', label: 'Modüller', icon: 'ti ti-puzzle', route: 'modules.index' },
          { id: 'admin.audit', label: 'Denetim kaydı', icon: 'ti ti-history', route: 'audit.index' },
        ],
      },
    ],
  })
}
