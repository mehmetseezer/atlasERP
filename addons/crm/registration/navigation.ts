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
          { id: 'crm.follow-ups', label: 'Takip listesi', icon: 'ti ti-phone', route: 'follow-ups.index', permission: 'crm.workspace.read' },
        ],
      },
      {
        id: 'crm.lead-group',
        label: 'Adaylar',
        icon: 'ti ti-user-plus',
        route: 'workspace.index',
        children: [
          {
            id: 'crm.leads',
            label: 'Adaylar',
            icon: 'ti ti-user-plus',
            route: 'leads.index',
            permission: 'crm.lead.read',
          },
          {
            id: 'crm.lead-import',
            label: 'Aday aktar',
            icon: 'ti ti-file-import',
            route: 'lead-import.new',
            permission: 'crm.lead.import',
          },
        ],
      },
      {
        id: 'crm.opportunity-group',
        label: 'Fırsatlar',
        icon: 'ti ti-target-arrow',
        route: 'workspace.index',
        children: [
          {
            id: 'crm.opportunities',
            label: 'Fırsatlar',
            icon: 'ti ti-target-arrow',
            route: 'opportunities.index',
            permission: 'crm.opportunity.read',
          },
          {
            id: 'crm.opportunities-board',
            label: 'Huni',
            icon: 'ti ti-layout-kanban',
            route: 'opportunities.board',
            permission: 'crm.opportunity.read',
          },
        ],
      },
      {
        id: 'crm.activity-group',
        label: 'Aktiviteler',
        icon: 'ti ti-calendar-event',
        route: 'workspace.index',
        children: [
          {
            id: 'crm.activities',
            label: 'Aktiviteler',
            icon: 'ti ti-calendar-event',
            route: 'activities.index',
            permission: 'crm.activity.read',
          },
          {
            id: 'crm.activities-calendar',
            label: 'Takvim',
            icon: 'ti ti-calendar',
            route: 'activities.calendar',
            permission: 'crm.activity.read',
          },
        ],
      },
      {
        id: 'crm.campaign-group',
        label: 'Kampanyalar',
        icon: 'ti ti-rocket',
        route: 'workspace.index',
        children: [
          {
            id: 'crm.campaigns',
            label: 'Kampanyalar',
            icon: 'ti ti-rocket',
            route: 'campaigns.index',
            permission: 'crm.campaign.read',
          },
        ],
      },
      {
        id: 'crm.reports',
        label: 'Raporlar',
        icon: 'ti ti-chart-bar',
        route: 'workspace.index',
        children: [
          {
            id: 'crm.page-overview',
            label: 'CRM panosu',
            icon: 'ti ti-layout-dashboard',
            route: 'pages.overview',
            permission: 'crm.overview-page.read',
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
            id: 'crm.opportunities-report-forecast',
            label: 'Satış tahmini',
            icon: 'ti ti-chart-line',
            route: 'opportunities.report-forecast',
            permission: 'crm.opportunity.report',
          },
          {
            id: 'crm.leads-report-sources',
            label: 'Kaynak raporu',
            icon: 'ti ti-chart-bar',
            route: 'leads.report-sources',
            permission: 'crm.lead.report',
          },
          {
            id: 'crm.activities-report-summary',
            label: 'Aktivite raporu',
            icon: 'ti ti-chart-bar',
            route: 'activities.report-summary',
            permission: 'crm.activity.report',
          },
        ],
      },
      {
        id: 'crm.setup',
        label: 'Kurulum',
        icon: 'ti ti-adjustments',
        route: 'workspace.index',
        children: [
          {
            id: 'crm.stages',
            label: 'Aşamalar',
            icon: 'ti ti-layout-kanban',
            route: 'stages.index',
            permission: 'crm.stage.read',
          },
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
            id: 'crm.scoring-rules',
            label: 'Puanlama kuralları',
            icon: 'ti ti-flame',
            route: 'scoring-rules.index',
            permission: 'crm.scoring-rule.read',
            menu: 'Kurulum',
          },
          {
            id: 'crm.web-forms',
            label: 'Web formları',
            icon: 'ti ti-forms',
            route: 'web-forms.index',
            permission: 'crm.web-form.read',
            menu: 'Kurulum',
          },
          {
            id: 'crm.settings',
            label: 'CRM ayarları',
            icon: 'ti ti-adjustments',
            route: 'settings.show',
            permission: 'crm.settings.manage',
          },
          // atlas:navigation
        ],
      },
    ],
  })
}
