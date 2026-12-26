import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide 'Kalite'. */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'quality',
    label: 'Kalite',
    icon: 'svg:quality',
    route: 'workspace.index',
    order: 350,
    children: [
      {
        id: 'quality.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [
          { id: 'quality.workspace', label: 'Kalite', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
        ],
      },
      {
        id: 'quality.inspection-list',
        label: 'Muayene',
        icon: 'ti ti-zoom-check',
        route: 'workspace.index',
        children: [
          {
            id: 'quality.inspections',
            label: 'Muayeneler',
            icon: 'ti ti-zoom-check',
            route: 'inspections.index',
            permission: 'quality.inspection.read',
          },
        ],
      },
      {
        id: 'quality.ncr-list',
        label: 'Uygunsuzluk',
        icon: 'ti ti-alert-octagon',
        route: 'workspace.index',
        children: [
          {
            id: 'quality.ncrs',
            label: 'Uygunsuzluklar',
            icon: 'ti ti-alert-octagon',
            route: 'ncrs.index',
            permission: 'quality.ncr.read',
          },
        ],
      },
      {
        id: 'quality.capa-list',
        label: 'DÖF',
        icon: 'ti ti-refresh-alert',
        route: 'workspace.index',
        children: [
          {
            id: 'quality.capas',
            label: 'DÖF kayıtları',
            icon: 'ti ti-refresh-alert',
            route: 'capas.index',
            permission: 'quality.capa.read',
          },
          {
            id: 'quality.capas-board',
            label: 'DÖF panosu',
            icon: 'ti ti-layout-kanban',
            route: 'capas.board',
            permission: 'quality.capa.read',
          },
          {
            id: 'quality.capa-actions',
            label: 'DÖF aksiyonları',
            icon: 'ti ti-checkbox',
            route: 'capa-actions.index',
            permission: 'quality.capa-action.read',
          },
        ],
      },
      {
        id: 'quality.master-data',
        label: 'Ana veriler',
        icon: 'ti ti-database',
        route: 'workspace.index',
        children: [
          {
            id: 'quality.plans',
            label: 'Kontrol planları',
            icon: 'ti ti-clipboard-list',
            route: 'plans.index',
            permission: 'quality.plan.read',
          },
          {
            id: 'quality.instruments',
            label: 'Ölçüm aletleri',
            icon: 'ti ti-ruler-measure',
            route: 'instruments.index',
            permission: 'quality.instrument.read',
          },
        ],
      },
      {
        id: 'quality.report-list',
        label: 'Raporlar',
        icon: 'ti ti-chart-bar',
        route: 'workspace.index',
        children: [
          {
            id: 'quality.capability',
            label: 'Süreç yeterliliği (Cpk)',
            icon: 'ti ti-chart-histogram',
            route: 'inspections.capability',
            permission: 'quality.inspection.report',
          },
          {
            id: 'quality.suppliers',
            label: 'Tedarikçi kalitesi',
            icon: 'ti ti-chart-bar',
            route: 'inspections.suppliers',
            permission: 'quality.inspection.report',
          },
          {
            id: 'quality.inspections-report-summary',
            label: 'Muayene sonuçları',
            icon: 'ti ti-chart-bar',
            route: 'inspections.report-summary',
            permission: 'quality.inspection.report',
          },
          {
            id: 'quality.ncrs-report-summary',
            label: 'Uygunsuzluk maliyeti ve Pareto',
            icon: 'ti ti-chart-bar',
            route: 'ncrs.report-summary',
            permission: 'quality.ncr.report',
          },
          {
            id: 'quality.capas-report-summary',
            label: 'DÖF durumu',
            icon: 'ti ti-chart-bar',
            route: 'capas.report-summary',
            permission: 'quality.capa.report',
          },
        ],
      },
      {
        id: 'quality.setup',
        label: 'Kurulum',
        icon: 'ti ti-settings',
        route: 'workspace.index',
        children: [
          {
            id: 'quality.aql-tables',
            label: 'AQL tabloları',
            icon: 'ti ti-table',
            route: 'aql-tables.index',
            permission: 'quality.aql-table.read',
          },
          {
            id: 'quality.ncr-types',
            label: 'Uygunsuzluk türleri',
            icon: 'ti ti-tag',
            route: 'ncr-types.index',
            permission: 'quality.ncr-type.read',
          },
          {
            id: 'quality.settings',
            label: 'Kalite ayarları',
            icon: 'ti ti-adjustments',
            route: 'settings.show',
            permission: 'quality.settings.manage',
          },
          // atlas:navigation
        ],
      },
    ],
  })
}
