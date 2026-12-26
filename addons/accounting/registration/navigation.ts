import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide "Genel muhasebe" (Modül Kitapçığı accounting, "Ekranlar ve menü"). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'accounting',
    label: 'Genel muhasebe',
    icon: 'svg:accounting',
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
          {
            id: 'accounting.recurring',
            label: 'Dağıtım şablonları',
            icon: 'ti ti-calendar-repeat',
            route: 'recurring.index',
            permission: 'accounting.entry.read',
          },
          // atlas:navigation
        ],
      },
      {
        id: 'accounting.books',
        label: 'Defterler',
        icon: 'ti ti-book',
        route: 'reports.journal',
        permission: 'accounting.report.read',
        children: [
          {
            id: 'accounting.journal-book',
            label: 'Yevmiye defteri',
            icon: 'ti ti-book',
            route: 'reports.journal',
            permission: 'accounting.report.read',
          },
          {
            id: 'accounting.general-ledger',
            label: 'Büyük defter',
            icon: 'ti ti-book-2',
            route: 'reports.ledger',
            permission: 'accounting.report.read',
          },
          {
            id: 'accounting.account-statement',
            label: 'Hesap ekstresi',
            icon: 'ti ti-file-text',
            route: 'reports.statement',
            permission: 'accounting.report.read',
          },
        ],
      },
      {
        id: 'accounting.statements',
        label: 'Mali tablolar',
        icon: 'ti ti-scale',
        route: 'reports.trial',
        permission: 'accounting.report.read',
        children: [
          {
            id: 'accounting.trial-balance',
            label: 'Mizan',
            icon: 'ti ti-scale',
            route: 'reports.trial',
            permission: 'accounting.report.read',
          },
          {
            id: 'accounting.balance-sheet',
            label: 'Bilanço',
            icon: 'ti ti-building-bank',
            route: 'reports.balance-sheet',
            permission: 'accounting.report.read',
          },
          {
            id: 'accounting.income-statement',
            label: 'Gelir tablosu',
            icon: 'ti ti-chart-line',
            route: 'reports.income-statement',
            permission: 'accounting.report.read',
          },
          {
            id: 'accounting.cost-center-report',
            label: 'Masraf merkezi raporu',
            icon: 'ti ti-hierarchy',
            route: 'reports.cost-centers',
            permission: 'accounting.report.read',
          },
        ],
      },
      {
        id: 'accounting.tax',
        label: 'Vergi',
        icon: 'ti ti-receipt-tax',
        route: 'vat-offsets.index',
        permission: 'accounting.vat.manage',
        children: [
          {
            id: 'accounting.vat-offsets',
            label: 'KDV mahsubu',
            icon: 'ti ti-receipt-tax',
            route: 'vat-offsets.index',
            permission: 'accounting.vat.manage',
          },
          {
            id: 'accounting.vat-returns',
            label: 'KDV hazırlık',
            icon: 'ti ti-file-invoice',
            route: 'vat-returns.index',
            permission: 'accounting.vat.manage',
          },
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
          {
            id: 'accounting.year-end',
            label: 'Yıl sonu kapanışı',
            icon: 'ti ti-calendar-event',
            route: 'year-end.index',
            permission: 'accounting.year.close',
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
          {
            id: 'accounting.cost-centers',
            label: 'Masraf merkezleri',
            icon: 'ti ti-hierarchy',
            route: 'cost-centers.index',
            permission: 'accounting.account.read',
          },
          {
            id: 'accounting.settings',
            label: 'Muhasebe parametreleri',
            icon: 'ti ti-settings',
            route: 'settings.show',
            permission: 'accounting.settings.manage',
          },
        ],
      },
    ],
  })
}
