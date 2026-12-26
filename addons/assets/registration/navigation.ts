import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide 'Sabit kıymetler'. */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'assets',
    label: 'Sabit kıymetler',
    icon: 'svg:assets',
    route: 'workspace.index',
    order: 155,
    children: [
      {
        id: 'assets.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [
          { id: 'assets.workspace', label: 'Sabit kıymetler', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
        ],
      },
      {
        id: 'assets.records',
        label: 'Kıymetler',
        icon: 'ti ti-list',
        route: 'workspace.index',
        children: [
          {
            id: 'assets.assets',
            label: 'Sabit kıymetler',
            icon: 'ti ti-building-factory',
            route: 'assets.index',
            permission: 'assets.asset.read',
          },
          {
            id: 'assets.pending-acquisitions',
            label: 'Bekleyen edinimler',
            icon: 'ti ti-inbox',
            route: 'pending-acquisitions.index',
            permission: 'assets.pending-acquisition.read',
          },
          // atlas:navigation
        ],
      },
      {
        id: 'assets.operations',
        label: 'İşlemler',
        icon: 'ti ti-calculator',
        route: 'workspace.index',
        children: [
          {
            id: 'assets.depreciation-runs',
            label: 'Amortisman çalıştırmaları',
            icon: 'ti ti-calculator',
            route: 'depreciation-runs.index',
            permission: 'assets.depreciation-run.read',
          },
          {
            id: 'assets.improvements',
            label: 'Değer artışları',
            icon: 'ti ti-trending-up',
            route: 'improvements.index',
            permission: 'assets.improvement.read',
          },
          {
            id: 'assets.revaluations',
            label: 'Yeniden değerlemeler',
            icon: 'ti ti-chart-arrows-vertical',
            route: 'revaluations.index',
            permission: 'assets.revaluation.read',
          },
          {
            id: 'assets.transfers',
            label: 'Kıymet transferleri',
            icon: 'ti ti-transfer',
            route: 'transfers.index',
            permission: 'assets.transfer.read',
          },
          {
            id: 'assets.disposals',
            label: 'Elden çıkarmalar',
            icon: 'ti ti-package-export',
            route: 'disposals.index',
            permission: 'assets.disposal.read',
          },
        ],
      },
      {
        id: 'assets.counting',
        label: 'Sayım',
        icon: 'ti ti-clipboard-check',
        route: 'workspace.index',
        children: [
          {
            id: 'assets.counts',
            label: 'Kıymet sayımları',
            icon: 'ti ti-clipboard-check',
            route: 'counts.index',
            permission: 'assets.count.read',
          },
        ],
      },
      {
        id: 'assets.reports',
        label: 'Raporlar',
        icon: 'ti ti-chart-bar',
        route: 'workspace.index',
        children: [
          {
            id: 'assets.assets-report-list',
            label: 'Sabit kıymet listesi',
            icon: 'ti ti-chart-bar',
            route: 'assets.report-list',
            permission: 'assets.asset.report',
          },
          {
            id: 'assets.disposals-report-summary',
            label: 'Elden çıkarma raporu',
            icon: 'ti ti-chart-bar',
            route: 'disposals.report-summary',
            permission: 'assets.disposal.report',
          },
          {
            id: 'assets.page-overview',
            label: 'Sabit kıymet panosu',
            icon: 'ti ti-layout-dashboard',
            route: 'pages.overview',
            permission: 'assets.overview-page.read',
          },
        ],
      },
      {
        id: 'assets.setup',
        label: 'Kurulum',
        icon: 'ti ti-settings',
        route: 'workspace.index',
        children: [
          {
            id: 'assets.classes',
            label: 'Kıymet sınıfları',
            icon: 'ti ti-category',
            route: 'classes.index',
            permission: 'assets.asset-class.read',
          },
          {
            id: 'assets.locations',
            label: 'Yerler',
            icon: 'ti ti-map-pin',
            route: 'locations.index',
            permission: 'assets.location.read',
          },
          {
            id: 'assets.settings',
            label: 'Sabit kıymet ayarları',
            icon: 'ti ti-adjustments',
            route: 'settings.show',
            permission: 'assets.settings.manage',
          },
        ],
      },
    ],
  })
}
