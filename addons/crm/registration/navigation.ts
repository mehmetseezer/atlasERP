import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide 'Müşteri ilişkileri'. */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'crm',
    label: 'Müşteri ilişkileri',
    icon: 'svg:crm',
    route: 'workspace.index',
    order: 500,
    children: [
      {
        id: 'crm.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [
          { id: 'crm.workspace', label: 'Müşteri ilişkileri', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
        ],
      },
      {
        id: 'crm.records',
        label: 'Kayıtlar',
        icon: 'ti ti-list',
        route: 'workspace.index',
        children: [
          {
            id: 'crm.sources',
            label: 'Kaynaklar',
            icon: 'ti ti-world',
            route: 'sources.index',
            permission: 'crm.source.read',
          },
          {
            id: 'crm.lost-reasons',
            label: 'Kayıp nedenleri',
            icon: 'ti ti-circle-x',
            route: 'lost-reasons.index',
            permission: 'crm.lost-reason.read',
          },
          {
            id: 'crm.stages',
            label: 'Aşamalar',
            icon: 'ti ti-layout-kanban',
            route: 'stages.index',
            permission: 'crm.stage.read',
          },
          {
            id: 'crm.campaigns',
            label: 'Kampanyalar',
            icon: 'ti ti-rocket',
            route: 'campaigns.index',
            permission: 'crm.campaign.read',
          },
          {
            id: 'crm.opportunities',
            label: 'Fırsatlar',
            icon: 'ti ti-target-arrow',
            route: 'opportunities.index',
            permission: 'crm.opportunity.read',
          },
          {
            id: 'crm.opportunities-report-pipeline',
            label: 'Huni raporu',
            icon: 'ti ti-chart-bar',
            route: 'opportunities.report-pipeline',
            permission: 'crm.opportunity.report',
          },
          {
            id: 'crm.opportunities-report-lost',
            label: 'Kayıp analizi',
            icon: 'ti ti-chart-bar',
            route: 'opportunities.report-lost',
            permission: 'crm.opportunity.report',
          },
          {
            id: 'crm.opportunities-board',
            label: 'Huni',
            icon: 'ti ti-layout-kanban',
            route: 'opportunities.board',
            permission: 'crm.opportunity.read',
          },
          {
            id: 'crm.leads',
            label: 'Adaylar',
            icon: 'ti ti-user-plus',
            route: 'leads.index',
            permission: 'crm.lead.read',
          },
          {
            id: 'crm.leads-report-sources',
            label: 'Kaynak raporu',
            icon: 'ti ti-chart-bar',
            route: 'leads.report-sources',
            permission: 'crm.lead.report',
          },
          {
            id: 'crm.activities',
            label: 'Aktiviteler',
            icon: 'ti ti-calendar-event',
            route: 'activities.index',
            permission: 'crm.activity.read',
          },
          {
            id: 'crm.activities-report-summary',
            label: 'Aktivite raporu',
            icon: 'ti ti-chart-bar',
            route: 'activities.report-summary',
            permission: 'crm.activity.report',
          },
          {
            id: 'crm.activities-calendar',
            label: 'Takvim',
            icon: 'ti ti-calendar',
            route: 'activities.calendar',
            permission: 'crm.activity.read',
          },
          {
            id: 'crm.page-overview',
            label: 'CRM panosu',
            icon: 'ti ti-layout-dashboard',
            route: 'pages.overview',
            permission: 'crm.overview-page.read',
          },
          // atlas:navigation
        ],
      },
    ],
  })
}
