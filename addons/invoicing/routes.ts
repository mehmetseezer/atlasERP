import router from '@adonisjs/core/services/router'

const InvoiceController = () => import('./controllers/invoice_controller.ts')
const InvoicingSettingsController = () => import('./controllers/invoicing_settings_controller.ts')
const AccountingController = () => import('./controllers/accounting_controller.ts')

export default function invoicingRoutes() {
  // ⚙️ Ayarlar (Parametreli /:id rotalarından önce tanımlanmalıdır)
  router.get('/settings', [InvoicingSettingsController, 'index']).as('invoicing.settings')
  router.post('/settings', [InvoicingSettingsController, 'update']).as('invoicing.settings.update')

  // 📊 Finansal Gösterge Paneli
  router.get('/', [InvoiceController, 'overview']).as('invoicing.overview')

  // 📄 Müşteri & Tedarikçi Faturaları
  router.get('/invoices', [InvoiceController, 'invoices']).as('invoicing.invoices')
  router.get('/bills', [InvoiceController, 'bills']).as('invoicing.bills')

  // ➕ Yeni Fatura
  router.get('/create', [InvoiceController, 'create']).as('invoicing.create')
  router.post('/', [InvoiceController, 'store']).as('invoicing.store')

  // 📜 Tekdüzen Hesap Planı (Chart of Accounts)
  router.get('/chart-of-accounts', [AccountingController, 'chartOfAccounts']).as('accounting.chart')
  router.post('/chart-of-accounts', [AccountingController, 'storeAccount']).as('accounting.chart.store')

  // 📑 Yevmiye Defteri (Journal Entries)
  router.get('/journals', [AccountingController, 'journalEntries']).as('accounting.journals.index')
  router.get('/journals/create', [AccountingController, 'createJournalEntry']).as('accounting.journals.create')
  router.post('/journals', [AccountingController, 'storeJournalEntry']).as('accounting.journals.store')
  router.get('/journals/:id', [AccountingController, 'showJournalEntry']).as('accounting.journals.show')

  // 📈 Mali Raporlar (Mizan, Bilanço, Gelir Tablosu)
  router.get('/reports/trial-balance', [AccountingController, 'trialBalance']).as('accounting.reports.trial_balance')
  router.get('/reports/balance-sheet', [AccountingController, 'balanceSheet']).as('accounting.reports.balance_sheet')
  router.get('/reports/income-statement', [AccountingController, 'incomeStatement']).as('accounting.reports.income_statement')

  // ⚡ SO & PO'dan Tek Tık Fatura Üretme Rotaları
  router.post('/from-sales/:id', [InvoiceController, 'createFromSalesOrder']).as('invoicing.from_sales')
  router.post('/from-purchase/:id', [InvoiceController, 'createFromPurchaseOrder']).as('invoicing.from_purchase')

  // 🔍 Fatura Detayı & Aksiyonlar
  router.get('/:id', [InvoiceController, 'show']).as('invoicing.show')
  router.get('/:id/print', [InvoiceController, 'print']).as('invoicing.print')
  router.post('/:id/pay', [InvoiceController, 'pay']).as('invoicing.pay')
  router.post('/:id/cancel', [InvoiceController, 'cancel']).as('invoicing.cancel')
}
