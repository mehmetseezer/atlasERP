import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide "Cariler" (Modül Kitapçığı contacts, "Ekranlar ve menü"). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'contacts',
    label: 'Cariler',
    icon: 'svg:contacts',
    route: 'workspace.index',
    order: 100,
    children: [
      {
        id: 'contacts.partners',
        label: 'Cariler',
        icon: 'ti ti-address-book',
        route: 'partners.index',
        children: [
          { id: 'contacts.all', label: 'Tüm cariler', icon: 'ti ti-address-book', route: 'partners.index' },
          { id: 'contacts.customers', label: 'Müşteriler', icon: 'ti ti-user-check', route: 'partners.customers' },
          { id: 'contacts.suppliers', label: 'Tedarikçiler', icon: 'ti ti-truck', route: 'partners.suppliers' },
          {
            id: 'contacts.prospects',
            label: 'Potansiyel müşteriler',
            icon: 'ti ti-user-search',
            route: 'partners.prospects',
          },
        ],
      },
      {
        id: 'contacts.periodic',
        label: 'İşlemler',
        icon: 'ti ti-arrows-exchange',
        route: 'consents.index',
        children: [
          { id: 'contacts.consents', label: 'KVKK ve ileti izinleri', icon: 'ti ti-shield-check', route: 'consents.index' },
          {
            id: 'contacts.import',
            label: 'Carileri içe aktar',
            icon: 'ti ti-upload',
            route: 'partners.import',
            permission: 'contacts.partner.import',
          },
        ],
      },
      {
        id: 'contacts.setup',
        label: 'Kurulum',
        icon: 'ti ti-settings',
        route: 'partner-groups.index',
        children: [
          { id: 'contacts.groups', label: 'Cari grupları', icon: 'ti ti-folders', route: 'partner-groups.index' },
          { id: 'contacts.segments', label: 'Segmentler', icon: 'ti ti-chart-pie', route: 'segments.index' },
          {
            id: 'contacts.settings',
            label: 'Cari ayarları',
            icon: 'ti ti-settings',
            route: 'settings.show',
            permission: 'contacts.settings.manage',
          },
          // atlas:navigation
        ],
      },
    ],
  })
}
