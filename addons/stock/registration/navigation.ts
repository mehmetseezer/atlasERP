import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide "Stok yönetimi" (Modül Kitapçığı stock, "Ekranlar ve menü"). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'stock',
    label: 'Stok yönetimi',
    icon: 'ti ti-building-warehouse',
    route: 'workspace.index',
    order: 300,
    children: [
      { id: 'stock.workspace', label: 'Depo çalışma alanı', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
      // atlas:navigation
      {
        id: 'stock.setup',
        label: 'Kurulum',
        icon: 'ti ti-settings',
        route: 'warehouses.index',
        permission: 'stock.move.read',
        children: [
          { id: 'stock.warehouses', label: 'Depolar', icon: 'ti ti-building-warehouse', route: 'warehouses.index', permission: 'stock.move.read' },
          { id: 'stock.locations', label: 'Lokasyonlar', icon: 'ti ti-map-pin', route: 'locations.index', permission: 'stock.move.read' },
          { id: 'stock.settings', label: 'Stok ayarları', icon: 'ti ti-adjustments', route: 'settings.show', permission: 'stock.move.read' },
        ],
      },
    ],
  })
}
