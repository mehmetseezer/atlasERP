import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide 'Proje'. */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'project',
    label: 'Proje',
    icon: 'svg:project',
    route: 'workspace.index',
    order: 800,
    children: [
      {
        id: 'project.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [
          { id: 'project.workspace', label: 'Proje', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
        ],
      },
      {
        id: 'project.project-list',
        label: 'Projeler',
        icon: 'ti ti-briefcase',
        route: 'workspace.index',
        children: [
          {
            id: 'project.projects',
            label: 'Projeler',
            icon: 'ti ti-briefcase',
            route: 'projects.index',
            permission: 'project.project.read',
          },
          {
            id: 'project.projects-board',
            label: 'Proje panosu',
            icon: 'ti ti-layout-kanban',
            route: 'projects.board',
            permission: 'project.project.read',
          },
          {
            id: 'project.members',
            label: 'Ekip ve ücretler',
            icon: 'ti ti-users',
            route: 'members.index',
            permission: 'project.member.read',
          },
        ],
      },
      {
        id: 'project.task-list',
        label: 'Görevler',
        icon: 'ti ti-checklist',
        route: 'workspace.index',
        children: [
          {
            id: 'project.tasks',
            label: 'Görevler',
            icon: 'ti ti-checklist',
            route: 'tasks.index',
            permission: 'project.task.read',
          },
          {
            id: 'project.tasks-board',
            label: 'Görev panosu',
            icon: 'ti ti-layout-kanban',
            route: 'tasks.board',
            permission: 'project.task.read',
          },
          {
            id: 'project.tasks-calendar',
            label: 'Görev takvimi',
            icon: 'ti ti-calendar',
            route: 'tasks.calendar',
            permission: 'project.task.read',
          },
        ],
      },
      {
        id: 'project.time',
        label: 'Zaman',
        icon: 'ti ti-clock',
        route: 'workspace.index',
        children: [
          {
            id: 'project.timesheets-week',
            label: 'Haftalık çizelge',
            icon: 'ti ti-calendar-time',
            route: 'timesheets.week',
            permission: 'project.timesheet.create',
          },
          {
            id: 'project.timesheets',
            label: 'Zaman kayıtları',
            icon: 'ti ti-clock',
            route: 'timesheets.index',
            permission: 'project.timesheet.read',
          },
          {
            id: 'project.timesheets-approvals',
            label: 'Zaman onayı',
            icon: 'ti ti-checks',
            route: 'timesheets.approvals',
            permission: 'project.timesheet.approve',
          },
        ],
      },
      {
        id: 'hr.billing',
        label: 'Faturalama',
        icon: 'ti ti-receipt',
        route: 'workspace.index',
        children: [
          {
            id: 'project.billing',
            label: 'Zaman faturalama',
            icon: 'ti ti-file-invoice',
            route: 'billing.index',
            permission: 'project.timesheet.invoice',
          },
        ],
      },
      {
        id: 'project.reports',
        label: 'Raporlar',
        icon: 'ti ti-chart-bar',
        route: 'workspace.index',
        children: [
          {
            id: 'project.page-overview',
            label: 'Proje özeti',
            icon: 'ti ti-layout-dashboard',
            route: 'pages.overview',
            permission: 'project.overview-page.read',
          },
          {
            id: 'project.budgets',
            label: 'Bütçe takibi',
            icon: 'ti ti-gauge',
            route: 'budgets.index',
            permission: 'project.project.report',
          },
          {
            id: 'project.projects-report-summary',
            label: 'Proje raporu',
            icon: 'ti ti-chart-bar',
            route: 'projects.report-summary',
            permission: 'project.project.report',
          },
          {
            id: 'project.tasks-report-summary',
            label: 'Görev raporu',
            icon: 'ti ti-chart-bar',
            route: 'tasks.report-summary',
            permission: 'project.task.report',
          },
          {
            id: 'project.timesheets-report-time',
            label: 'Zaman raporu',
            icon: 'ti ti-chart-bar',
            route: 'timesheets.report-time',
            permission: 'project.timesheet.report',
          },
        ],
      },
      {
        id: 'project.setup',
        label: 'Kurulum',
        icon: 'ti ti-adjustments',
        route: 'workspace.index',
        children: [
          {
            id: 'project.task-statuses',
            label: 'Görev durumları',
            icon: 'ti ti-layout-kanban',
            route: 'task-statuses.index',
            permission: 'project.task-status.read',
          },
          {
            id: 'project.settings',
            label: 'Proje ayarları',
            icon: 'ti ti-adjustments',
            route: 'settings.show',
            permission: 'project.settings.manage',
          },
          // atlas:navigation
        ],
      },
    ],
  })
}
