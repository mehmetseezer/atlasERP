import type { NavigationItem, NavigationRegistry } from '@atlas/sdk'

const item = (id: string, label: string, icon: string, route: string, permission: string): NavigationItem => ({
  id: `manufacturing.${id}`,
  label,
  icon: `ti ti-${icon}`,
  route,
  permission: `manufacturing.${permission}`,
})

/** Modül seçicide 'Üretim'; menü grupları Modül Kitapçığı'ndaki gibidir. */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'manufacturing',
    label: 'Üretim',
    icon: 'svg:manufacturing',
    route: 'workspace.index',
    order: 330,
    children: [
      {
        id: 'manufacturing.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [{ id: 'manufacturing.workspace', label: 'Üretim', icon: 'ti ti-layout-dashboard', route: 'workspace.index' }],
      },
      {
        id: 'manufacturing.planning',
        label: 'Planlama',
        icon: 'ti ti-calendar-stats',
        route: 'workspace.index',
        children: [
          item('planning-board', 'Planlama tahtası', 'calendar-time', 'planning-board.show', 'work-order.read'),
          item('mrp-runs', 'İhtiyaç planlaması', 'calendar-stats', 'mrp-runs.index', 'mrp.read'),
          item('mrp-suggestions', 'Planlama önerileri', 'bulb', 'mrp-suggestions.index', 'mrp.read'),
          item('mrp-profile', 'İhtiyaç profili', 'timeline', 'mrp-profile.show', 'mrp.read'),
          item('forecasts', 'Satış tahminleri', 'chart-line', 'forecasts.index', 'forecast.read'),
        ],
      },
      {
        id: 'manufacturing.execution',
        label: 'Uygulama',
        icon: 'ti ti-clipboard-check',
        route: 'workspace.index',
        children: [
          item('shopfloor', 'Atölye ekranı', 'device-mobile', 'shopfloor.show', 'shopfloor.operate'),
          item('work-orders', 'İş emirleri', 'clipboard-check', 'work-orders.index', 'work-order.read'),
          item('subcontract-jobs', 'Fason işler', 'truck-delivery', 'subcontract-jobs.index', 'work-order.read'),
          item('work-orders-board', 'İş emri panosu', 'layout-kanban', 'work-orders.board', 'work-order.read'),
          item('work-orders-calendar', 'Üretim takvimi', 'calendar', 'work-orders.calendar', 'work-order.read'),
        ],
      },
      {
        id: 'manufacturing.master-data',
        label: 'Ana veriler',
        icon: 'ti ti-list',
        route: 'workspace.index',
        children: [
          item('boms', 'Ürün reçeteleri', 'hierarchy', 'boms.index', 'bom.read'),
          item('routings', 'Rotalar', 'flow', 'routings.index', 'routing.read'),
          item('workcenters', 'İş merkezleri', 'building-factory', 'workcenters.index', 'workcenter.read'),
          item('operators', 'Operatörler', 'user-check', 'operators.index', 'operator.read'),
          // atlas:navigation
        ],
      },
      {
        id: 'manufacturing.reports',
        label: 'Raporlar',
        icon: 'ti ti-chart-bar',
        route: 'workspace.index',
        children: [
          item('work-orders-report-summary', 'İş emri raporu', 'chart-bar', 'work-orders.report-summary', 'work-order.report'),
          item('oee', 'Ekipman etkinliği (OEE)', 'gauge', 'workcenters.oee', 'workcenter.report'),
        ],
      },
      {
        id: 'manufacturing.setup',
        label: 'Kurulum',
        icon: 'ti ti-adjustments',
        route: 'workspace.index',
        children: [item('planning-rules', 'Planlama kuralları', 'adjustments-horizontal', 'planning-rules.index', 'planning-rule.read'), item('settings', 'Üretim ayarları', 'adjustments', 'settings.show', 'settings.manage')],
      },
    ],
  })
}
