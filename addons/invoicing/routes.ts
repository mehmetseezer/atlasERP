import router from '@adonisjs/core/services/router'

const InvoiceController = () => import('./controllers/invoice_controller.ts')
const InvoicingSettingsController = () => import('./controllers/invoicing_settings_controller.ts')
const AccountingController = () => import('./controllers/accounting_controller.ts')
const BankStatementController = () => import('./controllers/bank_statement_controller.ts')
const DmsController = () => import('./controllers/dms_controller.ts')

export default function invoicingRoutes() {
  // ⚙️ Ayarlar (Parametreli /:id rotalarından önce tanımlanmalıdır)
  router.get('/settings', [InvoicingSettingsController, 'index']).as('invoicing.settings')
  router.post('/settings', [InvoicingSettingsController, 'update']).as('invoicing.settings.update')

  // 📁 Belge Yönetimi (DMS) & Akıllı Fatura Okuma (OCR)
  router.get('/dms', [DmsController, 'index']).as('invoicing.dms.index')
  router.post('/dms', [DmsController, 'store']).as('invoicing.dms.store')
  router
    .get('/dms/:id/digitize', [DmsController, 'digitize'])
    .as('invoicing.dms.digitize')
    .where('id', router.matchers.number())
  router
    .post('/dms/:id/convert', [DmsController, 'convertToBill'])
    .as('invoicing.dms.convert')
    .where('id', router.matchers.number())
  router
    .post('/dms/:id/delete', [DmsController, 'destroy'])
    .as('invoicing.dms.destroy')
    .where('id', router.matchers.number())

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
  router
    .post('/chart-of-accounts', [AccountingController, 'storeAccount'])
    .as('accounting.chart.store')

  // 📑 Yevmiye Defteri (Journal Entries)
  router.get('/journals', [AccountingController, 'journalEntries']).as('accounting.journals.index')
  router
    .get('/journals/create', [AccountingController, 'createJournalEntry'])
    .as('accounting.journals.create')
  router
    .post('/journals', [AccountingController, 'storeJournalEntry'])
    .as('accounting.journals.store')
  router
    .get('/journals/:id', [AccountingController, 'showJournalEntry'])
    .as('accounting.journals.show')
    .where('id', router.matchers.number())

  // 📈 Mali Raporlar (Mizan, Bilanço, Gelir Tablosu)
  router
    .get('/reports/trial-balance', [AccountingController, 'trialBalance'])
    .as('accounting.reports.trial_balance')
  router
    .get('/reports/balance-sheet', [AccountingController, 'balanceSheet'])
    .as('accounting.reports.balance_sheet')
  router
    .get('/reports/income-statement', [AccountingController, 'incomeStatement'])
    .as('accounting.reports.income_statement')

  // 🏦 Banka Ekstreleri & Otomatik Mutabakat (Bank Reconciliation)
  router
    .get('/bank-statements', [BankStatementController, 'index'])
    .as('accounting.bank_statements.index')
  router
    .post('/bank-statements', [BankStatementController, 'store'])
    .as('accounting.bank_statements.store')
  router
    .get('/bank-statements/:id/reconcile', [BankStatementController, 'reconcile'])
    .as('accounting.bank_statements.reconcile')
    .where('id', router.matchers.number())
  router
    .post('/bank-statements/reconcile-line/:lineId', [BankStatementController, 'processReconcile'])
    .as('accounting.bank_statements.process_line')
    .where('lineId', router.matchers.number())

  // ⚡ SO & PO'dan Tek Tık Fatura Üretme Rotaları
  router
    .post('/from-sales/:id', [InvoiceController, 'createFromSalesOrder'])
    .as('invoicing.from_sales')
    .where('id', router.matchers.number())
  router
    .post('/from-purchase/:id', [InvoiceController, 'createFromPurchaseOrder'])
    .as('invoicing.from_purchase')
    .where('id', router.matchers.number())

  // 🔍 Fatura Detayı & Aksiyonlar (Tüm URL Varyasyonları: /invoicing/:id, /invoicing/invoices/:id, /invoicing/bills/:id)
  router
    .get('/:id', [InvoiceController, 'show'])
    .as('invoicing.show')
    .where('id', router.matchers.number())
  router
    .get('/invoices/:id', [InvoiceController, 'show'])
    .as('invoicing.invoices.show')
    .where('id', router.matchers.number())
  router
    .get('/bills/:id', [InvoiceController, 'show'])
    .as('invoicing.bills.show')
    .where('id', router.matchers.number())

  router
    .get('/:id/print', [InvoiceController, 'print'])
    .as('invoicing.print')
    .where('id', router.matchers.number())
  router
    .get('/invoices/:id/print', [InvoiceController, 'print'])
    .as('invoicing.invoices.print')
    .where('id', router.matchers.number())
  router
    .get('/bills/:id/print', [InvoiceController, 'print'])
    .as('invoicing.bills.print')
    .where('id', router.matchers.number())

  router
    .get('/:id/ubl', [InvoiceController, 'downloadUbl'])
    .as('invoicing.ubl')
    .where('id', router.matchers.number())
  router
    .get('/invoices/:id/ubl', [InvoiceController, 'downloadUbl'])
    .as('invoicing.invoices.ubl')
    .where('id', router.matchers.number())

  router
    .get('/:id/ubl-preview', [InvoiceController, 'previewUbl'])
    .as('invoicing.ubl_preview')
    .where('id', router.matchers.number())
  router
    .get('/invoices/:id/ubl-preview', [InvoiceController, 'previewUbl'])
    .as('invoicing.invoices.ubl_preview')
    .where('id', router.matchers.number())

  router
    .post('/:id/pay', [InvoiceController, 'pay'])
    .as('invoicing.pay')
    .where('id', router.matchers.number())
  router
    .post('/:id/cancel', [InvoiceController, 'cancel'])
    .as('invoicing.cancel')
    .where('id', router.matchers.number())

  // 📚 /accounting URL Kolaylık & Geriye Uyumluluk Rotaları (Addon içinde izole)
  router
    .group(() => {
      router.get('/', ({ response }) => response.redirect('/invoicing/reports/trial-balance'))
      router.get('/chart-of-accounts', ({ response }) =>
        response.redirect('/invoicing/chart-of-accounts')
      )
      router.post('/chart-of-accounts', [AccountingController, 'storeAccount'])
      router.get('/journals', ({ request, response }) => {
        const type = request.input('type')
        const q = request.input('q')
        const params = new URLSearchParams()
        if (type) params.set('type', type)
        if (q) params.set('q', q)
        const qs = params.toString()
        return response.redirect(`/invoicing/journals${qs ? `?${qs}` : ''}`)
      })
      router.get('/journals/create', ({ response }) =>
        response.redirect('/invoicing/journals/create')
      )
      router.post('/journals', [AccountingController, 'storeJournalEntry'])
      router.get('/journals/:id', ({ params, response }) =>
        response.redirect(`/invoicing/journals/${params.id}`)
      )
      router.get('/reports/trial-balance', ({ response }) =>
        response.redirect('/invoicing/reports/trial-balance')
      )
      router.get('/reports/balance-sheet', ({ response }) =>
        response.redirect('/invoicing/reports/balance-sheet')
      )
      router.get('/reports/income-statement', ({ response }) =>
        response.redirect('/invoicing/reports/income-statement')
      )
      router.get('/bank-statements', ({ response }) =>
        response.redirect('/invoicing/bank-statements')
      )
      router.post('/bank-statements', [BankStatementController, 'store'])
      router.get('/bank-statements/:id/reconcile', ({ params, response }) =>
        response.redirect(`/invoicing/bank-statements/${params.id}/reconcile`)
      )
      router.post('/bank-statements/reconcile-line/:lineId', [
        BankStatementController,
        'processReconcile',
      ])
    })
    .prefix('/accounting')
}
