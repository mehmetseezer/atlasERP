import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide "Finans" (Modül Kitapçığı finance, "Ekranlar ve menü"). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'finance',
    label: 'Finans',
    icon: 'ti ti-cash',
    route: 'workspace.index',
    order: 140,
    permission: 'finance.workspace.read',
    children: [
      {
        id: 'finance.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [
          { id: 'finance.workspace', label: 'Finans', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
        ],
      },
      {
        id: 'finance.invoices',
        label: 'Faturalar',
        icon: 'ti ti-file-invoice',
        route: 'invoices.index',
        children: [
          {
            id: 'finance.invoice-list',
            label: 'Satış faturaları',
            icon: 'ti ti-file-invoice',
            route: 'invoices.index',
            permission: 'finance.invoice.read',
          },
          {
            id: 'finance.bill-list',
            label: 'Alış faturaları',
            icon: 'ti ti-receipt',
            route: 'bills.index',
            permission: 'finance.vendor-bill.read',
          },
          // atlas:navigation
        ],
      },
      {
        id: 'finance.partners',
        label: 'Cari',
        icon: 'ti ti-users',
        route: 'partners.index',
        permission: 'finance.ledger.read',
        children: [
          {
            id: 'finance.partner-balances',
            label: 'Cari hesaplar',
            icon: 'ti ti-users',
            route: 'partners.index',
            permission: 'finance.ledger.read',
          },
        ],
      },
    ],
  })
}
