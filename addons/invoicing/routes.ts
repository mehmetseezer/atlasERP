import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const InvoiceController = () => import('./controllers/invoice_controller.ts')
const InvoicingSettingsController = () => import('./controllers/invoicing_settings_controller.ts')
const AccountingController = () => import('./controllers/accounting_controller.ts')
const BankStatementController = () => import('./controllers/bank_statement_controller.ts')
const DmsController = () => import('./controllers/dms_controller.ts')
const FinanceEnterpriseController = () => import('./controllers/finance_enterprise_controller.ts')

export default function invoicingRoutes() {
  // ⚙️ Ayarlar (Parametreli /:id rotalarından önce tanımlanmalıdır)
  router
    .get('/settings', [InvoicingSettingsController, 'index'])
    .as('invoicing.settings')
    .use(middleware.permission('invoicing.invoice.view'))
  router
    .post('/settings', [InvoicingSettingsController, 'update'])
    .as('invoicing.settings.update')
    .use(middleware.permission('invoicing.accounting.journals'))

  // 📁 Belge Yönetimi (DMS) & Akıllı Fatura Okuma (OCR)
  router
    .get('/dms', [DmsController, 'index'])
    .as('invoicing.dms.index')
    .use(middleware.permission('invoicing.invoice.view'))
  router
    .post('/dms', [DmsController, 'store'])
    .as('invoicing.dms.store')
    .use(middleware.permission('invoicing.invoice.create'))
  router
    .get('/dms/:id/digitize', [DmsController, 'digitize'])
    .as('invoicing.dms.digitize')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.view'))
  router
    .post('/dms/:id/convert', [DmsController, 'convertToBill'])
    .as('invoicing.dms.convert')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.create'))
  router
    .post('/dms/:id/delete', [DmsController, 'destroy'])
    .as('invoicing.dms.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.create'))

  // 📊 Finansal Gösterge Paneli
  router
    .get('/', [InvoiceController, 'overview'])
    .as('invoicing.overview')
    .use(middleware.permission('invoicing.invoice.view'))

  // 📄 Müşteri & Tedarikçi Faturaları
  router
    .get('/invoices', [InvoiceController, 'invoices'])
    .as('invoicing.invoices')
    .use(middleware.permission('invoicing.invoice.view'))
  router
    .get('/bills', [InvoiceController, 'bills'])
    .as('invoicing.bills')
    .use(middleware.permission('invoicing.invoice.view'))

  // ➕ Yeni Fatura
  router
    .get('/create', [InvoiceController, 'create'])
    .as('invoicing.create')
    .use(middleware.permission('invoicing.invoice.create'))
  router
    .post('/', [InvoiceController, 'store'])
    .as('invoicing.store')
    .use(middleware.permission('invoicing.invoice.create'))

  // 📜 Tekdüzen Hesap Planı (Chart of Accounts)
  router
    .get('/chart-of-accounts', [AccountingController, 'chartOfAccounts'])
    .as('accounting.chart')
    .use(middleware.permission('invoicing.accounting.journals'))
  router
    .post('/chart-of-accounts', [AccountingController, 'storeAccount'])
    .as('accounting.chart.store')
    .use(middleware.permission('invoicing.accounting.journals'))

  // 📑 Yevmiye Defteri (Journal Entries)
  router
    .get('/journals', [AccountingController, 'journalEntries'])
    .as('accounting.journals.index')
    .use(middleware.permission('invoicing.accounting.journals'))
  router
    .get('/journals/create', [AccountingController, 'createJournalEntry'])
    .as('accounting.journals.create')
    .use(middleware.permission('invoicing.accounting.journals'))
  router
    .post('/journals', [AccountingController, 'storeJournalEntry'])
    .as('accounting.journals.store')
    .use(middleware.permission('invoicing.accounting.journals'))
  router
    .get('/journals/:id', [AccountingController, 'showJournalEntry'])
    .as('accounting.journals.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.accounting.journals'))

  // 📈 Mali Raporlar (Mizan, Bilanço, Gelir Tablosu)
  router
    .get('/reports/trial-balance', [AccountingController, 'trialBalance'])
    .as('accounting.reports.trial_balance')
    .use(middleware.permission('invoicing.accounting.journals'))
  router
    .get('/reports/balance-sheet', [AccountingController, 'balanceSheet'])
    .as('accounting.reports.balance_sheet')
    .use(middleware.permission('invoicing.accounting.journals'))
  router
    .get('/reports/income-statement', [AccountingController, 'incomeStatement'])
    .as('accounting.reports.income_statement')
    .use(middleware.permission('invoicing.accounting.journals'))

  // Enterprise Finance Workspaces: AR/AP Aging, KDV Tax Return & Fiscal Periods
  router
    .get('/reports/aging', [FinanceEnterpriseController, 'aging'])
    .as('accounting.reports.aging')
    .use(middleware.permission('invoicing.invoice.view'))
  router
    .get('/reports/tax-return', [FinanceEnterpriseController, 'taxReturn'])
    .as('accounting.reports.tax_return')
    .use(middleware.permission('invoicing.accounting.journals'))
  router
    .get('/fiscal-periods', [FinanceEnterpriseController, 'fiscalPeriods'])
    .as('accounting.fiscal_periods')
    .use(middleware.permission('invoicing.accounting.journals'))
  router
    .post('/fiscal-periods/:id/status', [FinanceEnterpriseController, 'updateFiscalPeriodStatus'])
    .as('accounting.fiscal_periods.status')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.accounting.journals'))

  // 🏦 Banka Ekstreleri & Otomatik Mutabakat (Bank Reconciliation)
  router
    .get('/bank-statements', [BankStatementController, 'index'])
    .as('accounting.bank_statements.index')
    .use(middleware.permission('invoicing.accounting.journals'))
  router
    .post('/bank-statements', [BankStatementController, 'store'])
    .as('accounting.bank_statements.store')
    .use(middleware.permission('invoicing.accounting.journals'))
  router
    .get('/bank-statements/:id/reconcile', [BankStatementController, 'reconcile'])
    .as('accounting.bank_statements.reconcile')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.accounting.journals'))
  router
    .post('/bank-statements/reconcile-line/:lineId', [BankStatementController, 'processReconcile'])
    .as('accounting.bank_statements.process_line')
    .where('lineId', router.matchers.number())
    .use(middleware.permission('invoicing.accounting.journals'))

  // ⚡ SO & PO'dan Tek Tık Fatura Üretme Rotaları
  router
    .post('/from-sales/:id', [InvoiceController, 'createFromSalesOrder'])
    .as('invoicing.from_sales')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.create'))
  router
    .post('/from-purchase/:id', [InvoiceController, 'createFromPurchaseOrder'])
    .as('invoicing.from_purchase')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.create'))

  // 🔍 Fatura Detayı & Aksiyonlar (Tüm URL Varyasyonları: /invoicing/:id, /invoicing/invoices/:id, /invoicing/bills/:id)
  router
    .get('/:id', [InvoiceController, 'show'])
    .as('invoicing.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.view'))
  router
    .get('/invoices/:id', [InvoiceController, 'show'])
    .as('invoicing.invoices.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.view'))
  router
    .get('/bills/:id', [InvoiceController, 'show'])
    .as('invoicing.bills.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.view'))

  router
    .get('/:id/print', [InvoiceController, 'print'])
    .as('invoicing.print')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.view'))
  router
    .get('/invoices/:id/print', [InvoiceController, 'print'])
    .as('invoicing.invoices.print')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.view'))
  router
    .get('/bills/:id/print', [InvoiceController, 'print'])
    .as('invoicing.bills.print')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.view'))

  router
    .get('/:id/ubl', [InvoiceController, 'downloadUbl'])
    .as('invoicing.ubl')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.view'))
  router
    .get('/invoices/:id/ubl', [InvoiceController, 'downloadUbl'])
    .as('invoicing.invoices.ubl')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.view'))

  router
    .get('/:id/ubl-preview', [InvoiceController, 'previewUbl'])
    .as('invoicing.ubl_preview')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.view'))
  router
    .get('/invoices/:id/ubl-preview', [InvoiceController, 'previewUbl'])
    .as('invoicing.invoices.ubl_preview')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.view'))

  router
    .post('/:id/pay', [InvoiceController, 'pay'])
    .as('invoicing.pay')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.payment.register'))
  router
    .post('/:id/cancel', [InvoiceController, 'cancel'])
    .as('invoicing.cancel')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.create'))

  // 🏛️ GİB e-Dönüşüm Gönderim & Durum Sorgulama
  router
    .post('/:id/einvoice/send', [InvoiceController, 'sendToGib'])
    .as('invoicing.einvoice.send')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.create'))
  router
    .post('/:id/einvoice/sync', [InvoiceController, 'syncGibStatus'])
    .as('invoicing.einvoice.sync')
    .where('id', router.matchers.number())
    .use(middleware.permission('invoicing.invoice.view'))

  // 📚 /invoicing/accounting Geriye Uyumluluk Yönlendirmeleri (RBAC Korumalı)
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
      router
        .get('/journals/:id', ({ params, response }) =>
          response.redirect(`/invoicing/journals/${params.id}`)
        )
        .where('id', router.matchers.number())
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
      router
        .get('/bank-statements/:id/reconcile', ({ params, response }) =>
          response.redirect(`/invoicing/bank-statements/${params.id}/reconcile`)
        )
        .where('id', router.matchers.number())
      router
        .post('/bank-statements/reconcile-line/:lineId', [
          BankStatementController,
          'processReconcile',
        ])
        .where('lineId', router.matchers.number())
    })
    .prefix('/accounting')
    .use(middleware.permission('invoicing.accounting.journals'))
}
