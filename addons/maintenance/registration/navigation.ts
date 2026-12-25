import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide 'Bakım'. */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'maintenance',
    label: 'Bakım',
    icon: 'svg:maintenance',
    route: 'workspace.index',
    order: 340,
    children: [
      {
        id: 'maintenance.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [
          { id: 'maintenance.workspace', label: 'Bakım', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
        ],
      },
      {
        id: 'maintenance.request-list',
        label: 'Talepler',
        icon: 'ti ti-alert-triangle',
        route: 'workspace.index',
        children: [
          {
            id: 'maintenance.requests',
            label: 'Arıza bildirimleri',
            icon: 'ti ti-alert-triangle',
            route: 'requests.index',
            permission: 'maintenance.request.read',
          },
        ],
      },
      {
        id: 'maintenance.order-list',
        label: 'İş emirleri',
        icon: 'ti ti-clipboard-check',
        route: 'workspace.index',
        children: [
          {
            id: 'maintenance.work-orders',
            label: 'Bakım iş emirleri',
            icon: 'ti ti-clipboard-check',
            route: 'work-orders.index',
            permission: 'maintenance.work-order.read',
          },
          {
            id: 'maintenance.work-orders-board',
            label: 'Bakım panosu',
            icon: 'ti ti-layout-kanban',
            route: 'work-orders.board',
            permission: 'maintenance.work-order.read',
          },
          {
            id: 'maintenance.work-orders-calendar',
            label: 'Bakım takvimi',
            icon: 'ti ti-calendar',
            route: 'work-orders.calendar',
            permission: 'maintenance.work-order.read',
          },
        ],
      },
      {
        id: 'maintenance.equipment',
        label: 'Ekipman',
        icon: 'ti ti-tool',
        route: 'workspace.index',
        children: [
          {
            id: 'maintenance.equipment-list',
            label: 'Ekipmanlar',
            icon: 'ti ti-tool',
            route: 'equipment-list.index',
            permission: 'maintenance.equipment.read',
          },
          {
            id: 'maintenance.meters',
            label: 'Sayaçlar',
            icon: 'ti ti-gauge',
            route: 'meters.index',
            permission: 'maintenance.meter.read',
          },
          {
            id: 'maintenance.meter-readings',
            label: 'Sayaç okumaları',
            icon: 'ti ti-history',
            route: 'meter-readings.index',
            permission: 'maintenance.meter-reading.read',
          },
        ],
      },
      {
        id: 'maintenance.plan-list',
        label: 'Planlar',
        icon: 'ti ti-calendar-time',
        route: 'workspace.index',
        children: [
          {
            id: 'maintenance.plans',
            label: 'Bakım planları',
            icon: 'ti ti-calendar-time',
            route: 'plans.index',
            permission: 'maintenance.plan.read',
          },
        ],
      },
      {
        id: 'maintenance.report-list',
        label: 'Raporlar',
        icon: 'ti ti-chart-bar',
        route: 'workspace.index',
        children: [
          {
            id: 'maintenance.performance',
            label: 'Ekipman performansı',
            icon: 'ti ti-chart-bar',
            route: 'equipment-list.performance',
            permission: 'maintenance.equipment.report',
          },
          {
            id: 'maintenance.work-orders-report-summary',
            label: 'Bakım maliyeti ve duruş',
            icon: 'ti ti-chart-bar',
            route: 'work-orders.report-summary',
            permission: 'maintenance.work-order.report',
          },
          {
            id: 'maintenance.requests-report-summary',
            label: 'Arıza analizi',
            icon: 'ti ti-chart-bar',
            route: 'requests.report-summary',
            permission: 'maintenance.request.report',
          },
        ],
      },
      {
        id: 'maintenance.setup',
        label: 'Kurulum',
        icon: 'ti ti-settings',
        route: 'workspace.index',
        children: [
          {
            id: 'maintenance.equipment-types',
            label: 'Ekipman türleri',
            icon: 'ti ti-category',
            route: 'equipment-types.index',
            permission: 'maintenance.equipment-type.read',
          },
          {
            id: 'maintenance.failure-codes',
            label: 'Arıza kodları',
            icon: 'ti ti-tag',
            route: 'failure-codes.index',
            permission: 'maintenance.failure-code.read',
          },
          {
            id: 'maintenance.teams',
            label: 'Bakım ekipleri',
            icon: 'ti ti-users',
            route: 'teams.index',
            permission: 'maintenance.team.read',
          },
          {
            id: 'maintenance.checklists',
            label: 'Kontrol listeleri',
            icon: 'ti ti-checklist',
            route: 'checklists.index',
            permission: 'maintenance.checklist.read',
          },
          {
            id: 'maintenance.settings',
            label: 'Bakım ayarları',
            icon: 'ti ti-adjustments',
            route: 'settings.show',
            permission: 'maintenance.settings.manage',
          },
          // atlas:navigation
        ],
      },
    ],
  })
}
