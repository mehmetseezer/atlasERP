import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide "e-Belge" (Modül Kitapçığı edocument, "Ekranlar ve menü"). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'edocument',
    label: 'e-Belge',
    icon: 'svg:edocument',
    route: 'workspace.index',
    order: 160,
    permission: 'edocument.workspace.read',
    children: [
      {
        id: 'edocument.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [
          { id: 'edocument.workspace', label: 'e-Belge', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
        ],
      },
      {
        id: 'edocument.outgoing',
        label: 'Giden',
        icon: 'ti ti-send',
        route: 'efatura.index',
        permission: 'edocument.document.read',
        children: [
          {
            id: 'edocument.pending',
            label: 'Kesinleşecek faturalar',
            icon: 'ti ti-file-description',
            route: 'pending.show',
            permission: 'edocument.document.read',
          },
          {
            id: 'edocument.efatura-list',
            label: 'e-Faturalar',
            icon: 'ti ti-file-invoice',
            route: 'efatura.index',
            permission: 'edocument.document.read',
          },
          {
            id: 'edocument.earsiv-list',
            label: 'e-Arşiv faturalar',
            icon: 'ti ti-archive',
            route: 'earsiv.index',
            permission: 'edocument.document.read',
          },
          {
            id: 'edocument.eirsaliye-list',
            label: 'e-İrsaliyeler',
            icon: 'ti ti-truck-delivery',
            route: 'eirsaliye.index',
            permission: 'edocument.document.read',
          },
          // atlas:navigation
        ],
      },
      {
        id: 'edocument.incoming',
        label: 'Gelen',
        icon: 'ti ti-inbox',
        route: 'inbox-efatura.index',
        permission: 'edocument.inbox.read',
        children: [
          {
            id: 'edocument.inbox-efatura-list',
            label: 'Gelen e-Faturalar',
            icon: 'ti ti-inbox',
            route: 'inbox-efatura.index',
            permission: 'edocument.inbox.read',
          },
          {
            id: 'edocument.inbox-eirsaliye-list',
            label: 'Gelen e-İrsaliyeler',
            icon: 'ti ti-truck',
            route: 'inbox-eirsaliye.index',
            permission: 'edocument.inbox.read',
          },
        ],
      },
      {
        id: 'edocument.inquiry',
        label: 'Kontrol',
        icon: 'ti ti-calendar-stats',
        route: 'period.show',
        children: [
          {
            id: 'edocument.period',
            label: 'Dönem kontrolü',
            icon: 'ti ti-calendar-stats',
            route: 'period.show',
            permission: 'edocument.document.read',
          },
          {
            id: 'edocument.taxpayers',
            label: 'Mükellef sorgula',
            icon: 'ti ti-user-check',
            route: 'taxpayers.index',
            permission: 'edocument.taxpayer.query',
          },
        ],
      },
      {
        id: 'edocument.setup',
        label: 'Kurulum',
        icon: 'ti ti-settings',
        route: 'setup.show',
        permission: 'edocument.settings.manage',
        children: [
          {
            id: 'edocument.guide',
            label: 'Kurulum rehberi',
            icon: 'ti ti-list-check',
            route: 'setup.show',
            permission: 'edocument.settings.manage',
          },
          {
            id: 'edocument.settings',
            label: 'e-Belge ayarları',
            icon: 'ti ti-settings',
            route: 'settings.show',
            permission: 'edocument.settings.manage',
          },
          {
            id: 'edocument.series',
            label: 'Seriler',
            icon: 'ti ti-list-numbers',
            route: 'series.index',
            permission: 'edocument.settings.manage',
          },
          {
            id: 'edocument.provider',
            label: 'Entegratör',
            icon: 'ti ti-cloud-check',
            route: 'provider.show',
            permission: 'edocument.provider.manage',
          },
        ],
      },
    ],
  })
}
