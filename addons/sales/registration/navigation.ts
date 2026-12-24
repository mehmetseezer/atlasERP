import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide "Satış ve pazarlama" (Modül Kitapçığı sales, "Ekranlar ve menü"). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'sales',
    label: 'Satış ve pazarlama',
    icon: 'ti ti-shopping-cart',
    route: 'workspace',
    order: 120,
    permission: 'sales.order.read',
    children: [
      {
        id: 'sales.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace',
        children: [
          { id: 'sales.workspace', label: 'Satış yönetimi', icon: 'ti ti-layout-dashboard', route: 'workspace' },
        ],
      },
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
          {
            id: 'sales.return-list',
            label: 'İade siparişleri',
            icon: 'ti ti-arrow-back-up',
            route: 'returns.index',
            permission: 'sales.return.read',
          },
        ],
      },
      {
        id: 'sales.reports',
        label: 'Raporlar',
        icon: 'ti ti-chart-bar',
        route: 'reports.summary',
        permission: 'sales.report.read',
        children: [
          {
            id: 'sales.report-summary',
            label: 'Satış özeti',
            icon: 'ti ti-chart-bar',
            route: 'reports.summary',
            permission: 'sales.report.read',
          },
          {
            id: 'sales.report-aging',
            label: 'Açık sipariş yaşlandırma',
            icon: 'ti ti-calendar-stats',
            route: 'reports.aging',
            permission: 'sales.report.read',
          },
          {
            id: 'sales.report-pending',
            label: 'Sevk bekleyen',
            icon: 'ti ti-truck-delivery',
            route: 'reports.pending',
            permission: 'sales.report.read',
          },
          {
            id: 'sales.report-uninvoiced',
            label: 'Faturalanmamış sevkiyat',
            icon: 'ti ti-receipt',
            route: 'reports.uninvoiced',
            permission: 'sales.report.read',
          },
        ],
      },
      {
        id: 'sales.master',
        label: 'Ana veriler',
        icon: 'ti ti-users',
        route: 'terms.index',
        children: [
          { id: 'sales.customers', label: 'Müşteriler', icon: 'ti ti-user-check', route: 'go.customers' },
          { id: 'sales.terms', label: 'Müşteri ticari ayarları', icon: 'ti ti-users', route: 'terms.index' },
          { id: 'sales.pricelists', label: 'Fiyat listeleri', icon: 'ti ti-tag', route: 'go.pricelists' },
          // atlas:navigation
        ],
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
            id: 'sales.return-reasons',
            label: 'İade nedenleri',
            icon: 'ti ti-list',
            route: 'return-reasons.index',
            permission: 'sales.settings.manage',
          },
          {
            id: 'sales.approval-rules',
            label: 'Onay kuralları',
            icon: 'ti ti-flow',
            route: 'go.approval-rules',
            permission: 'sales.settings.manage',
          },
          {
            id: 'sales.sequences',
            label: 'Numara serileri',
            icon: 'ti ti-list-numbers',
            route: 'go.sequences',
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
