import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide 'İnsan kaynakları'. */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'hr',
    label: 'İnsan kaynakları',
    icon: 'svg:hr',
    route: 'workspace.index',
    order: 700,
    children: [
      {
        id: 'hr.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [
          { id: 'hr.workspace', label: 'İnsan kaynakları', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
        ],
      },
      {
        id: 'hr.people',
        label: 'Personel',
        icon: 'ti ti-users',
        route: 'workspace.index',
        children: [
          {
            id: 'hr.employees',
            label: 'Personeller',
            icon: 'ti ti-users',
            route: 'employees.index',
            permission: 'hr.employee.read',
          },
          {
            id: 'hr.employments',
            label: 'İstihdam dönemleri',
            icon: 'ti ti-file-text',
            route: 'employments.index',
            permission: 'hr.employment.read',
          },
        ],
      },
      {
        id: 'hr.leave',
        label: 'İzin',
        icon: 'ti ti-calendar-event',
        route: 'workspace.index',
        children: [
          {
            id: 'hr.leave-requests',
            label: 'İzin talepleri',
            icon: 'ti ti-calendar-event',
            route: 'leave-requests.index',
            permission: 'hr.leave-request.read',
          },
          {
            id: 'hr.leave-requests-calendar',
            label: 'İzin takvimi',
            icon: 'ti ti-calendar',
            route: 'leave-requests.calendar',
            permission: 'hr.leave-request.read',
          },
          {
            id: 'hr.leave-balances',
            label: 'İzin bakiyeleri',
            icon: 'ti ti-hourglass',
            route: 'leave-balances.index',
            permission: 'hr.leave-request.read',
          },
          {
            id: 'hr.leave-entitlements',
            label: 'İzin hak edişleri',
            icon: 'ti ti-calendar-stats',
            route: 'leave-entitlements.index',
            permission: 'hr.leave-entitlement.read',
          },
        ],
      },
      {
        id: 'hr.organization',
        label: 'Organizasyon',
        icon: 'ti ti-hierarchy',
        route: 'workspace.index',
        children: [
          {
            id: 'hr.departments',
            label: 'Departmanlar',
            icon: 'ti ti-hierarchy',
            route: 'departments.index',
            permission: 'hr.department.read',
          },
          {
            id: 'hr.positions',
            label: 'Pozisyonlar',
            icon: 'ti ti-id-badge-2',
            route: 'positions.index',
            permission: 'hr.position.read',
          },
        ],
      },
      {
        id: 'hr.reports',
        label: 'Raporlar',
        icon: 'ti ti-chart-bar',
        route: 'workspace.index',
        children: [
          {
            id: 'hr.page-overview',
            label: 'İK panosu',
            icon: 'ti ti-layout-dashboard',
            route: 'pages.overview',
            permission: 'hr.overview-page.read',
          },
          {
            id: 'hr.employees-report-headcount',
            label: 'Personel raporu',
            icon: 'ti ti-chart-bar',
            route: 'employees.report-headcount',
            permission: 'hr.employee.report',
          },
          {
            id: 'hr.employments-report-turnover',
            label: 'Giriş ve çıkış raporu',
            icon: 'ti ti-chart-bar',
            route: 'employments.report-turnover',
            permission: 'hr.employment.report',
          },
          {
            id: 'hr.leave-requests-report-usage',
            label: 'İzin kullanımı',
            icon: 'ti ti-chart-bar',
            route: 'leave-requests.report-usage',
            permission: 'hr.leave-request.report',
          },
        ],
      },
      {
        id: 'hr.setup',
        label: 'Kurulum',
        icon: 'ti ti-adjustments',
        route: 'workspace.index',
        children: [
          {
            id: 'hr.leave-types',
            label: 'İzin türleri',
            icon: 'ti ti-category',
            route: 'leave-types.index',
            permission: 'hr.leave-type.read',
          },
          {
            id: 'hr.holidays',
            label: 'Resmî tatiller',
            icon: 'ti ti-calendar',
            route: 'holidays.index',
            permission: 'hr.holiday.read',
          },
          {
            id: 'hr.termination-codes',
            label: 'Çıkış nedenleri (SGK)',
            icon: 'ti ti-logout',
            route: 'termination-codes.index',
            permission: 'hr.termination-code.read',
          },
          {
            id: 'hr.settings',
            label: 'İnsan kaynakları ayarları',
            icon: 'ti ti-adjustments',
            route: 'settings.show',
            permission: 'hr.settings.manage',
          },
          // atlas:navigation
        ],
      },
    ],
  })
}
