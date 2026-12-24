import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide "Genel muhasebe" (Modül Kitapçığı accounting, "Ekranlar ve menü"). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'accounting',
    label: 'Genel muhasebe',
    icon: 'ti ti-report-analytics',
    route: 'workspace.index',
    order: 150,
    permission: 'accounting.workspace.read',
    children: [
      {
        id: 'accounting.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [
          {
            id: 'accounting.workspace',
            label: 'Genel muhasebe',
            icon: 'ti ti-layout-dashboard',
            route: 'workspace.index',
          },
        ],
      },
      {
        id: 'accounting.entries',
        label: 'Fişler',
        icon: 'ti ti-notes',
        route: 'entries.index',
        permission: 'accounting.entry.read',
        children: [
          {
            id: 'accounting.entry-list',
            label: 'Yevmiye fişleri',
            icon: 'ti ti-notes',
            route: 'entries.index',
            permission: 'accounting.entry.read',
          },
          {
            id: 'accounting.entry-new',
            label: 'Fiş girişi',
            icon: 'ti ti-plus',
            route: 'entries.new',
            permission: 'accounting.entry.create',
          },
          {
            id: 'accounting.reversals',
            label: 'Ters kayıtlar',
            icon: 'ti ti-arrow-back-up',
            route: 'reversals.index',
            permission: 'accounting.entry.read',
          },
          {
            id: 'accounting.posting-events',
            label: 'Eşlenemeyen olaylar',
            icon: 'ti ti-alert-triangle',
            route: 'postings.index',
            permission: 'accounting.entry.read',
          },
          // atlas:navigation
        ],
      },
      {
        id: 'accounting.period',
        label: 'Dönem',
        icon: 'ti ti-calendar',
        route: 'periods.index',
        children: [
          {
            id: 'accounting.periods',
            label: 'Mali yıllar ve dönemler',
            icon: 'ti ti-calendar',
            route: 'periods.index',
          },
        ],
      },
      {
        id: 'accounting.setup',
        label: 'Kurulum',
        icon: 'ti ti-settings',
        route: 'accounts.index',
        permission: 'accounting.account.read',
        children: [
          {
            id: 'accounting.accounts',
            label: 'Hesap planı',
            icon: 'ti ti-list-details',
            route: 'accounts.index',
            permission: 'accounting.account.read',
          },
          {
            id: 'accounting.mapping-rules',
            label: 'Hesap belirleme kuralları',
            icon: 'ti ti-adjustments',
            route: 'mapping.index',
            permission: 'accounting.mapping.manage',
          },
        ],
      },
    ],
  })
}
