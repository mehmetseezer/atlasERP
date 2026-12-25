import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide 'Perakende satış'. */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'pos',
    label: 'Perakende satış',
    icon: 'svg:pos',
    route: 'workspace.index',
    order: 125,
    children: [
      {
        id: 'pos.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [
          { id: 'pos.workspace', label: 'Perakende satış', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
        ],
      },
      {
        id: 'pos.records',
        label: 'Kayıtlar',
        icon: 'ti ti-list',
        route: 'workspace.index',
        children: [
          {
            id: 'pos.terminal',
            label: 'Kasa ekranı',
            icon: 'ti ti-cash-register',
            route: 'terminal.index',
            permission: 'pos.terminal.sell',
            menu: 'İşlemler',
          },
          {
            id: 'pos.shifts',
            label: 'Vardiyalar',
            icon: 'ti ti-clock',
            route: 'shifts.index',
            permission: 'pos.shift.read',
            menu: 'İşlemler',
          },
          {
            id: 'pos.receipts',
            label: 'Fişler',
            icon: 'ti ti-receipt',
            route: 'receipts.index',
            permission: 'pos.receipt.read',
            menu: 'İşlemler',
          },
          {
            id: 'pos.gift-cards',
            label: 'Hediye çekleri',
            icon: 'ti ti-gift',
            route: 'gift-cards.index',
            permission: 'pos.gift-card.read',
            menu: 'İşlemler',
          },
          {
            id: 'pos.reports',
            label: 'Perakende raporları',
            icon: 'ti ti-report-analytics',
            route: 'reports.index',
            permission: 'pos.report.read',
            menu: 'Raporlar',
          },
          {
            id: 'pos.stores',
            label: 'Mağazalar',
            icon: 'ti ti-building-store',
            route: 'stores.index',
            permission: 'pos.store.read',
            menu: 'Kurulum',
          },
          {
            id: 'pos.registers',
            label: 'Kasalar ve ÖKC',
            icon: 'ti ti-device-desktop',
            route: 'registers.index',
            permission: 'pos.register.read',
            menu: 'Kurulum',
          },
          {
            id: 'pos.cashiers',
            label: 'Kasiyer yetkileri',
            icon: 'ti ti-user-check',
            route: 'cashiers.index',
            permission: 'pos.cashier.read',
            menu: 'Kurulum',
          },
          {
            id: 'pos.settings',
            label: 'Perakende ayarları',
            icon: 'ti ti-adjustments',
            route: 'settings.show',
            permission: 'pos.settings.manage',
            menu: 'Kurulum',
          },
          // atlas:navigation
        ],
      },
    ],
  })
}
