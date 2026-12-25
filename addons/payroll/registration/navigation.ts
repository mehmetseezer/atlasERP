import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide 'Bordro'. */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'payroll',
    label: 'Bordro',
    icon: 'svg:payroll',
    route: 'workspace.index',
    order: 710,
    children: [
      {
        id: 'payroll.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [
          { id: 'payroll.workspace', label: 'Bordro', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
        ],
      },
      {
        id: 'payroll.records',
        label: 'Kayıtlar',
        icon: 'ti ti-list',
        route: 'workspace.index',
        children: [
          {
            id: 'payroll.settings',
            label: 'Bordro ayarları',
            icon: 'ti ti-adjustments',
            route: 'settings.show',
            permission: 'payroll.settings.manage',
          },
          {
            id: 'payroll.parameters',
            label: 'Yasal parametreler',
            icon: 'ti ti-scale',
            route: 'parameters.index',
            permission: 'payroll.parameter.read',
            menu: 'Kurulum',
          },
          {
            id: 'payroll.items',
            label: 'Ödeme ve kesinti türleri',
            icon: 'ti ti-list-details',
            route: 'items.index',
            permission: 'payroll.item.read',
            menu: 'Kurulum',
          },
          {
            id: 'payroll.incentives',
            label: 'SGK teşvikleri',
            icon: 'ti ti-discount-check',
            route: 'incentives.index',
            permission: 'payroll.incentive.read',
            menu: 'Kurulum',
          },
          {
            id: 'payroll.contracts',
            label: 'Ücret tanımları',
            icon: 'ti ti-coin',
            route: 'contracts.index',
            permission: 'payroll.contract.read',
            menu: 'Personel',
          },
          {
            id: 'payroll.periods',
            label: 'Bordro dönemleri',
            icon: 'ti ti-calendar-dollar',
            route: 'periods.index',
            permission: 'payroll.period.read',
            menu: 'Dönem',
          },
          {
            id: 'payroll.timesheets',
            label: 'Puantajlar',
            icon: 'ti ti-clock-check',
            route: 'timesheets.index',
            permission: 'payroll.timesheet.read',
            menu: 'Dönem',
          },
          {
            id: 'payroll.adjustments',
            label: 'Değişken girişler',
            icon: 'ti ti-plus-minus',
            route: 'adjustments.index',
            permission: 'payroll.adjustment.read',
            menu: 'Dönem',
          },
          {
            id: 'payroll.advances',
            label: 'Avanslar',
            icon: 'ti ti-cash',
            route: 'advances.index',
            permission: 'payroll.advance.read',
            menu: 'Personel',
          },
          {
            id: 'payroll.garnishments',
            label: 'İcralar',
            icon: 'ti ti-gavel',
            route: 'garnishments.index',
            permission: 'payroll.garnishment.read',
            menu: 'Personel',
          },
          {
            id: 'payroll.terminations',
            label: 'Kıdem ve ihbar hesabı',
            icon: 'ti ti-door-exit',
            route: 'terminations.index',
            permission: 'payroll.termination.read',
            menu: 'Çıkış',
          },
          // atlas:navigation
        ],
      },
    ],
  })
}
