import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide "Stok yönetimi" (Modül Kitapçığı stock, "Ekranlar ve menü"). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'stock',
    label: 'Stok yönetimi',
    icon: 'svg:stock',
    route: 'workspace.index',
    order: 300,
    children: [
      { id: 'stock.workspace', label: 'Depo çalışma alanı', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
      {
        id: 'stock.operations',
        label: 'İşlemler',
        icon: 'ti ti-arrows-exchange',
        route: 'receipts.index',
        permission: 'stock.transfer.read',
        children: [
          { id: 'stock.work', label: 'Depo işleri', icon: 'ti ti-checklist', route: 'work.index', permission: 'stock.transfer.read' },
          { id: 'stock.receipts', label: 'Mal kabuller', icon: 'ti ti-inbox', route: 'receipts.index', permission: 'stock.transfer.read' },
          { id: 'stock.deliveries', label: 'Sevkiyatlar', icon: 'ti ti-truck-delivery', route: 'deliveries.index', permission: 'stock.transfer.read' },
          { id: 'stock.internal', label: 'Depo transferleri', icon: 'ti ti-arrows-exchange', route: 'internal.index', permission: 'stock.transfer.read' },
          { id: 'stock.returns', label: 'İadeler', icon: 'ti ti-arrow-back-up', route: 'returns.index', permission: 'stock.transfer.read' },
          { id: 'stock.production', label: 'Üretim hareketleri', icon: 'ti ti-building-factory', route: 'production.index', permission: 'stock.transfer.read' },
        ],
      },
      {
        id: 'stock.stock',
        label: 'Stok',
        icon: 'ti ti-packages',
        route: 'products.index',
        permission: 'stock.move.read',
        children: [
          { id: 'stock.products', label: 'Stok durumu', icon: 'ti ti-package', route: 'products.index', permission: 'stock.move.read' },
          { id: 'stock.quants', label: 'Lokasyon bazında stok', icon: 'ti ti-packages', route: 'quants.index', permission: 'stock.move.read' },
          { id: 'stock.lots', label: 'Lot ve seriler', icon: 'ti ti-barcode', route: 'lots.index', permission: 'stock.move.read' },
          { id: 'stock.moves', label: 'Stok hareketleri', icon: 'ti ti-list', route: 'moves.index', permission: 'stock.move.read' },
          { id: 'stock.adjustments', label: 'Fire ve düzeltme', icon: 'ti ti-adjustments', route: 'adjustments.index', permission: 'stock.adjustment.read' },
        ],
      },
      {
        id: 'stock.counting',
        label: 'Sayım',
        icon: 'ti ti-clipboard-check',
        route: 'counts.index',
        permission: 'stock.count.read',
        children: [{ id: 'stock.counts', label: 'Sayımlar', icon: 'ti ti-clipboard-check', route: 'counts.index', permission: 'stock.count.read' }],
      },
      {
        id: 'stock.valuation',
        label: 'Değerleme',
        icon: 'ti ti-coins',
        route: 'valuations.index',
        permission: 'stock.valuation.read',
        children: [
          { id: 'stock.valuations', label: 'Stok değerleme', icon: 'ti ti-coins', route: 'valuations.index', permission: 'stock.valuation.read' },
          { id: 'stock.cost-closings', label: 'Maliyet kapanışı', icon: 'ti ti-lock', route: 'cost-closings.index', permission: 'stock.valuation.read' },
          { id: 'stock.period-locks', label: 'Dönem kilitleri', icon: 'ti ti-lock', route: 'period-locks.index', permission: 'stock.valuation.read' },
        ],
      },
      {
        id: 'stock.reports',
        label: 'Raporlar',
        icon: 'ti ti-chart-bar',
        route: 'reports.expiry',
        permission: 'stock.move.read',
        children: [
          { id: 'stock.reports.inventory', label: 'Envanter ve stok değeri', icon: 'ti ti-coins', route: 'reports.inventory', permission: 'stock.valuation.read' },
          { id: 'stock.reports.expiry', label: 'SKT raporu', icon: 'ti ti-calendar-event', route: 'reports.expiry', permission: 'stock.move.read' },
          { id: 'stock.reports.counts', label: 'Sayım farkları', icon: 'ti ti-clipboard-check', route: 'reports.count-differences', permission: 'stock.count.read' },
          { id: 'stock.reports.aging', label: 'Stok yaşlandırma', icon: 'ti ti-hourglass', route: 'reports.aging', permission: 'stock.valuation.read' },
          { id: 'stock.reports.abc', label: 'ABC analizi', icon: 'ti ti-chart-pie', route: 'reports.abc', permission: 'stock.valuation.read' },
          { id: 'stock.reports.turnover', label: 'Devir hızı', icon: 'ti ti-refresh', route: 'reports.turnover', permission: 'stock.valuation.read' },
          { id: 'stock.reports.dead-stock', label: 'Ölü stok', icon: 'ti ti-clock-off', route: 'reports.dead-stock', permission: 'stock.valuation.read' },
        ],
      },
      {
        id: 'stock.planning',
        label: 'Planlama',
        icon: 'ti ti-refresh',
        route: 'replenishment.index',
        permission: 'stock.reorder-rule.read',
        children: [
          { id: 'stock.replenishment', label: 'İkmal önerileri', icon: 'ti ti-shopping-cart', route: 'replenishment.index', permission: 'stock.reorder-rule.read' },
          { id: 'stock.reorder-rules', label: 'Yeniden sipariş kuralları', icon: 'ti ti-refresh', route: 'reorder-rules.index', permission: 'stock.reorder-rule.read' },
        ],
      },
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
