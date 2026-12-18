import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide "Satış ve pazarlama" (Modül Kitapçığı sales, "Ekranlar ve menü"). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'sales',
    label: 'Satış ve pazarlama',
    icon: 'ti ti-shopping-cart',
    route: 'orders.index',
    order: 120,
    permission: 'sales.order.read',
    children: [
      {
        id: 'sales.orders',
        label: 'Siparişler',
        icon: 'ti ti-shopping-cart',
        route: 'orders.index',
        children: [
          { id: 'sales.order-list', label: 'Satış siparişleri', icon: 'ti ti-shopping-cart', route: 'orders.index' },
          {
            id: 'sales.quotation-list',
            label: 'Satış teklifleri',
            icon: 'ti ti-file-invoice',
            route: 'quotations.index',
            permission: 'sales.quotation.read',
          },
        ],
      },
      {
        id: 'sales.master',
        label: 'Ana veriler',
        icon: 'ti ti-users',
        route: 'terms.index',
        children: [{ id: 'sales.terms', label: 'Müşteri ticari ayarları', icon: 'ti ti-users', route: 'terms.index' }],
      },
      {
        id: 'sales.setup',
        label: 'Kurulum',
        icon: 'ti ti-settings',
        route: 'lost-reasons.index',
        permission: 'sales.settings.manage',
        children: [
          {
            id: 'sales.lost-reasons',
            label: 'Kayıp nedenleri',
            icon: 'ti ti-list',
            route: 'lost-reasons.index',
            permission: 'sales.settings.manage',
          },
          {
            id: 'sales.settings',
            label: 'Satış ayarları',
            icon: 'ti ti-adjustments',
            route: 'settings.show',
            permission: 'sales.settings.manage',
          },
        ],
      },
    ],
  })
}
