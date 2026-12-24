import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide "e-Belge" (Modül Kitapçığı edocument, "Ekranlar ve menü"). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'edocument',
    label: 'e-Belge',
    icon: 'ti ti-file-invoice',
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
          // atlas:navigation
        ],
      },
      {
        id: 'edocument.inquiry',
        label: 'Sorgu',
        icon: 'ti ti-user-check',
        route: 'taxpayers.index',
        permission: 'edocument.taxpayer.query',
        children: [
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
        route: 'settings.show',
        permission: 'edocument.settings.manage',
        children: [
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
