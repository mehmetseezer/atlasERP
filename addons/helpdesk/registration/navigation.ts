import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide 'Destek'. */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'helpdesk',
    label: 'Destek',
    icon: 'svg:helpdesk',
    route: 'workspace.index',
    order: 850,
    children: [
      {
        id: 'helpdesk.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [
          { id: 'helpdesk.workspace', label: 'Destek', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
        ],
      },
      {
        id: 'helpdesk.ticket-list',
        label: 'Biletler',
        icon: 'ti ti-headset',
        route: 'workspace.index',
        children: [
          {
            id: 'helpdesk.tickets-mine',
            label: 'Biletlerim',
            icon: 'ti ti-user-check',
            route: 'tickets.mine',
            permission: 'helpdesk.ticket.read',
          },
          {
            id: 'helpdesk.tickets-team',
            label: 'Ekibimin biletleri',
            icon: 'ti ti-users',
            route: 'tickets.team',
            permission: 'helpdesk.ticket.read',
          },
          {
            id: 'helpdesk.tickets',
            label: 'Tüm biletler',
            icon: 'ti ti-headset',
            route: 'tickets.index',
            permission: 'helpdesk.ticket.read',
          },
          {
            id: 'helpdesk.tickets-board',
            label: 'Bilet panosu',
            icon: 'ti ti-layout-kanban',
            route: 'tickets.board',
            permission: 'helpdesk.ticket.read',
          },
        ],
      },
      {
        id: 'helpdesk.knowledge',
        label: 'Bilgi bankası',
        icon: 'ti ti-book',
        route: 'workspace.index',
        children: [
          {
            id: 'helpdesk.articles',
            label: 'Makaleler',
            icon: 'ti ti-book',
            route: 'articles.index',
            permission: 'helpdesk.article.read',
          },
        ],
      },
      {
        id: 'helpdesk.report-list',
        label: 'Raporlar',
        icon: 'ti ti-chart-bar',
        route: 'workspace.index',
        children: [
          {
            id: 'helpdesk.tickets-report-summary',
            label: 'Bilet raporu',
            icon: 'ti ti-chart-bar',
            route: 'tickets.report-summary',
            permission: 'helpdesk.ticket.report',
          },
          {
            id: 'helpdesk.satisfaction',
            label: 'Memnuniyet raporu',
            icon: 'ti ti-mood-smile',
            route: 'satisfaction.index',
            permission: 'helpdesk.ticket.report',
          },
        ],
      },
      {
        id: 'helpdesk.setup',
        label: 'Kurulum',
        icon: 'ti ti-settings',
        route: 'workspace.index',
        children: [
          {
            id: 'helpdesk.teams',
            label: 'Ekipler',
            icon: 'ti ti-users-group',
            route: 'teams.index',
            permission: 'helpdesk.team.read',
          },
          {
            id: 'helpdesk.team-members',
            label: 'Ekip üyeleri',
            icon: 'ti ti-user-check',
            route: 'team-members.index',
            permission: 'helpdesk.team-member.read',
          },
          {
            id: 'helpdesk.categories',
            label: 'Kategoriler',
            icon: 'ti ti-category',
            route: 'categories.index',
            permission: 'helpdesk.category.read',
          },
          {
            id: 'helpdesk.sla-policies',
            label: 'SLA politikaları',
            icon: 'ti ti-clock-exclamation',
            route: 'sla-policies.index',
            permission: 'helpdesk.sla-policy.read',
          },
          {
            id: 'helpdesk.macros',
            label: 'Yanıt şablonları',
            icon: 'ti ti-message-forward',
            route: 'macros.index',
            permission: 'helpdesk.macro.read',
          },
          {
            id: 'helpdesk.mailboxes',
            label: 'E-posta adresleri',
            icon: 'ti ti-mail',
            route: 'mailboxes.index',
            permission: 'helpdesk.mailbox.read',
          },
          {
            id: 'helpdesk.settings',
            label: 'Destek ayarları',
            icon: 'ti ti-adjustments',
            route: 'settings.show',
            permission: 'helpdesk.settings.manage',
          },
          // atlas:navigation
        ],
      },
    ],
  })
}
