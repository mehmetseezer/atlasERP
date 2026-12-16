import type { NavigationRegistry } from '@atlas/sdk'

/** Kabuk menüsü (PDF 4.3 registration/navigation.ts); öğe route'un iznini devralır. */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({ id: 'notes', label: 'Örnek Notlar', icon: 'ti ti-notes', route: 'notes.index', order: 900 })
  navigation.add({
    id: 'demo',
    label: 'Satış ve pazarlama (önizleme)',
    icon: 'ti ti-receipt',
    route: 'demo.workspace',
    order: 910,
    children: [
      { id: 'demo.ws', label: 'Satış yönetimi', icon: 'ti ti-layout-dashboard', route: 'demo.workspace' },
      {
        id: 'demo.orders-section',
        label: 'Siparişler',
        icon: 'ti ti-receipt',
        route: 'demo.orders',
        children: [
          { id: 'demo.orders', label: 'Satış siparişleri', icon: 'ti ti-receipt', route: 'demo.orders' },
          { id: 'demo.orders.new', label: 'Yeni satış siparişi', icon: 'ti ti-file-plus', route: 'demo.orders.new' },
        ],
      },
    ],
  })
}
