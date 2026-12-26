import type { NavigationRegistry } from '@atlas/sdk'

/** Modül seçicide "Finans" (Modül Kitapçığı finance, "Ekranlar ve menü"). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: 'finance',
    label: 'Finans',
    icon: 'svg:finance',
    route: 'workspace.index',
    order: 140,
    permission: 'finance.workspace.read',
    children: [
      {
        id: 'finance.workspaces',
        label: 'Çalışma alanları',
        icon: 'ti ti-layout-dashboard',
        route: 'workspace.index',
        children: [
          { id: 'finance.workspace', label: 'Finans', icon: 'ti ti-layout-dashboard', route: 'workspace.index' },
        ],
      },
      {
        id: 'finance.invoices',
        label: 'Faturalar',
        icon: 'ti ti-file-invoice',
        route: 'invoices.index',
        children: [
          {
            id: 'finance.invoice-list',
            label: 'Satış faturaları',
            icon: 'ti ti-file-invoice',
            route: 'invoices.index',
            permission: 'finance.invoice.read',
          },
          {
            id: 'finance.bill-list',
            label: 'Alış faturaları',
            icon: 'ti ti-receipt',
            route: 'bills.index',
            permission: 'finance.vendor-bill.read',
          },
          {
            id: 'finance.return-list',
            label: 'İade faturaları',
            icon: 'ti ti-arrow-back-up',
            route: 'returns.index',
          },
          // atlas:navigation
        ],
      },
      {
        id: 'finance.partners',
        label: 'Cari',
        icon: 'ti ti-users',
        route: 'partners.index',
        permission: 'finance.ledger.read',
        children: [
          {
            id: 'finance.partner-balances',
            label: 'Cari hesaplar',
            icon: 'ti ti-users',
            route: 'partners.index',
            permission: 'finance.ledger.read',
          },
          {
            id: 'finance.aging',
            label: 'Yaşlandırma',
            icon: 'ti ti-calendar-due',
            route: 'aging.index',
            permission: 'finance.ledger.read',
          },
        ],
      },
      {
        id: 'finance.payments',
        label: 'Tahsilat ve ödeme',
        icon: 'ti ti-cash',
        route: 'receipts.index',
        permission: 'finance.payment.read',
        children: [
          {
            id: 'finance.receipt-list',
            label: 'Tahsilatlar',
            icon: 'ti ti-arrow-down',
            route: 'receipts.index',
            permission: 'finance.payment.read',
          },
          {
            id: 'finance.payment-list',
            label: 'Ödemeler',
            icon: 'ti ti-arrow-up',
            route: 'payments.index',
            permission: 'finance.payment.read',
          },
          {
            id: 'finance.payment-request-list',
            label: 'Ödeme talepleri',
            icon: 'ti ti-user-dollar',
            route: 'payment-requests.index',
            permission: 'finance.payment-request.read',
          },
        ],
      },
      {
        id: 'finance.instruments',
        label: 'Çek ve senet',
        icon: 'ti ti-notes',
        route: 'instruments.index',
        permission: 'finance.instrument.read',
        children: [
          {
            id: 'finance.instrument-portfolio',
            label: 'Portföy',
            icon: 'ti ti-notes',
            route: 'instruments.index',
            permission: 'finance.instrument.read',
          },
          {
            id: 'finance.issued-instruments',
            label: 'Verilen çek ve senetler',
            icon: 'ti ti-file-text',
            route: 'issued-instruments.index',
            permission: 'finance.instrument.read',
          },
          {
            id: 'finance.instrument-slips',
            label: 'Bordrolar',
            icon: 'ti ti-arrows-exchange',
            route: 'instrument-slips.index',
            permission: 'finance.instrument.read',
          },
        ],
      },
      {
        id: 'finance.treasury',
        label: 'Kasa ve banka',
        icon: 'ti ti-building-bank',
        route: 'cash-entries.index',
        children: [
          {
            id: 'finance.cashboxes',
            label: 'Kasalar',
            icon: 'ti ti-wallet',
            route: 'cashboxes.index',
            permission: 'finance.cash.read',
          },
          {
            id: 'finance.bank-accounts',
            label: 'Banka hesapları',
            icon: 'ti ti-building-bank',
            route: 'bank-accounts.index',
            permission: 'finance.bank.read',
          },
          {
            id: 'finance.cash-entries',
            label: 'Fişler ve virman',
            icon: 'ti ti-receipt',
            route: 'cash-entries.index',
          },
          {
            id: 'finance.bank-statements',
            label: 'Banka ekstreleri',
            icon: 'ti ti-file-import',
            route: 'bank-statements.index',
            permission: 'finance.bank.reconcile',
          },
        ],
      },
      {
        id: 'finance.reports',
        label: 'Raporlar',
        icon: 'ti ti-report-analytics',
        route: 'reports.vat',
        children: [
          {
            id: 'finance.vat-report',
            label: 'KDV dökümü',
            icon: 'ti ti-receipt-tax',
            route: 'reports.vat',
            permission: 'finance.report.read',
          },
          {
            id: 'finance.turnover-report',
            label: 'Ba/Bs mutabakat listesi',
            icon: 'ti ti-list-details',
            route: 'reports.turnover',
            permission: 'finance.report.read',
          },
          {
            id: 'finance.cash-report',
            label: 'Kasa raporu ve gün sonu',
            icon: 'ti ti-wallet',
            route: 'reports.cash',
            permission: 'finance.cash.read',
          },
          {
            id: 'finance.instrument-report',
            label: 'Çek ve senet vadeleri',
            icon: 'ti ti-calendar-due',
            route: 'reports.instruments',
            permission: 'finance.instrument.read',
          },
          {
            id: 'finance.dispatch-report',
            label: 'Faturalanmamış sevkler',
            icon: 'ti ti-truck-delivery',
            route: 'reports.dispatches',
            permission: 'finance.invoice.read',
          },
        ],
      },
      {
        id: 'finance.setup',
        label: 'Kurulum',
        icon: 'ti ti-settings',
        route: 'settings.show',
        permission: 'finance.settings.manage',
        children: [
          {
            id: 'finance.settings',
            label: 'Finans ayarları',
            icon: 'ti ti-adjustments',
            route: 'settings.show',
            permission: 'finance.settings.manage',
          },
          {
            id: 'finance.bank-rules',
            label: 'Eşleştirme kuralları',
            icon: 'ti ti-filter-cog',
            route: 'bank-rules.index',
            permission: 'finance.bank.reconcile',
          },
        ],
      },
    ],
  })
}
