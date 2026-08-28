import router from '@adonisjs/core/services/router'

const InvoiceController = () => import('./controllers/invoice_controller.ts')
const InvoicingSettingsController = () => import('./controllers/invoicing_settings_controller.ts')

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

  // ⚡ SO & PO'dan Tek Tık Fatura Üretme Rotaları
  router.post('/from-sales/:id', [InvoiceController, 'createFromSalesOrder']).as('invoicing.from_sales')
  router.post('/from-purchase/:id', [InvoiceController, 'createFromPurchaseOrder']).as('invoicing.from_purchase')

  // 🔍 Fatura Detayı & Aksiyonlar
  router.get('/:id', [InvoiceController, 'show']).as('invoicing.show')
  router.get('/:id/print', [InvoiceController, 'print']).as('invoicing.print')
  router.post('/:id/pay', [InvoiceController, 'pay']).as('invoicing.pay')
  router.post('/:id/cancel', [InvoiceController, 'cancel']).as('invoicing.cancel')
}
