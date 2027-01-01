import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide "Satın alma" (Modül Kitapçığı 15.7). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'purchase',
    label: 'Satın alma',
    icon: 'svg:purchase',
    route: 'workspace.index',
    order: 130,
    permission: 'purchase.order.read',
    children: [
      {
        id: 'purchase.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [
          { id: 'purchase.workspace', label: 'Satın alma', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
        ],
      },
      {
        id: 'purchase.requisitions',
        label: 'Talepler',
        icon: 'ti ti-file-description',
        route: 'requisitions.index',
        permission: 'purchase.requisition.read',
        children: [
          {
            id: 'purchase.requisition-list',
            label: 'Satın alma talepleri',
            icon: 'ti ti-file-description',
            route: 'requisitions.index',
            permission: 'purchase.requisition.read',
          },
          {
            id: 'purchase.to-buy',
            label: 'Satın alınacaklar',
            icon: 'ti ti-shopping-cart',
            route: 'pool.index',
            permission: 'purchase.order.create',
          },
          {
            id: 'purchase.reorder-suggestions',
            label: 'İkmal önerileri',
            icon: 'ti ti-truck-delivery',
            route: 'reorder.index',
            permission: 'purchase.requisition.read',
          },
        ],
      },
      {
        id: 'purchase.rfqs',
        label: 'Teklifler',
        icon: 'ti ti-file-description',
        route: 'rfqs.index',
        permission: 'purchase.rfq.read',
        children: [
          {
            id: 'purchase.rfq-list',
            label: 'Teklif istekleri',
            icon: 'ti ti-file-description',
            route: 'rfqs.index',
            permission: 'purchase.rfq.read',
          },
        ],
      },
      {
        id: 'purchase.agreements',
        label: 'Sözleşmeler',
        icon: 'ti ti-file-description',
        route: 'agreements.index',
        permission: 'purchase.agreement.read',
        children: [
          {
            id: 'purchase.agreement-list',
            label: 'Çerçeve sözleşmeler',
            icon: 'ti ti-file-description',
            route: 'agreements.index',
            permission: 'purchase.agreement.read',
          },
        ],
      },
      {
        id: 'purchase.orders',
        label: 'Siparişler',
        icon: 'ti ti-receipt',
        route: 'orders.index',
        children: [
          { id: 'purchase.order-list', label: 'Satın alma siparişleri', icon: 'ti ti-receipt', route: 'orders.index' },
          { id: 'purchase.billing', label: 'Faturası beklenenler', icon: 'ti ti-file-invoice', route: 'billing.index' },
          {
            id: 'purchase.return-list',
            label: 'İadeler',
            icon: 'ti ti-arrow-back-up',
            route: 'returns.index',
            permission: 'purchase.return.read',
          },
          {
            id: 'purchase.import-list',
            label: 'İthalat dosyaları',
            icon: 'ti ti-package',
            route: 'imports.index',
            permission: 'purchase.import.read',
          },
        ],
      },
      {
        id: 'purchase.matching',
        label: 'Eşleştirme',
        icon: 'ti ti-clipboard-check',
        route: 'match.index',
        children: [
          {
            id: 'purchase.match-list',
            label: 'Eşleştirme farkları',
            icon: 'ti ti-clipboard-check',
            route: 'match.index',
          },
        ],
      },
      {
        id: 'purchase.master-data',
        label: 'Ana veriler',
        icon: 'ti ti-database',
        route: 'supplier-prices.index',
        children: [
          {
            id: 'purchase.suppliers',
            label: 'Tedarikçiler',
            icon: 'ti ti-building',
            route: 'go.suppliers',
          },
          {
            id: 'purchase.supplier-prices',
            label: 'Tedarikçi fiyatları',
            icon: 'ti ti-tag',
            route: 'supplier-prices.index',
            permission: 'purchase.supplier-price.read',
          },
          // atlas:navigation
        ],
      },
      {
        id: 'purchase.reports',
        label: 'Raporlar',
        icon: 'ti ti-chart-bar',
        route: 'reports.index',
        permission: 'purchase.report.read',
        children: [
          {
            id: 'purchase.report-summary',
            label: 'Satın alma raporları',
            icon: 'ti ti-chart-bar',
            route: 'reports.index',
            permission: 'purchase.report.read',
          },
          {
            id: 'purchase.supplier-scores',
            label: 'Tedarikçi değerlendirme',
            icon: 'ti ti-chart-bar',
            route: 'scores.index',
            permission: 'purchase.supplier-score.read',
          },
        ],
      },
      {
        id: 'purchase.setup',
        label: 'Kurulum',
        icon: 'ti ti-settings',
        route: 'settings.show',
        permission: 'purchase.settings.manage',
        children: [
          {
            id: 'purchase.settings',
            label: 'Satın alma parametreleri',
            icon: 'ti ti-adjustments',
            route: 'settings.show',
            permission: 'purchase.settings.manage',
          },
          {
            id: 'purchase.approval-rules',
            label: 'Onay kuralları',
            icon: 'ti ti-clipboard-check',
            route: 'go.approval-rules',
            permission: 'purchase.settings.manage',
          },
          {
            id: 'purchase.sequences',
            label: 'Numara serileri',
            icon: 'ti ti-list-numbers',
            route: 'go.sequences',
            permission: 'purchase.settings.manage',
          },
        ],
      },
    ],
  })
}
