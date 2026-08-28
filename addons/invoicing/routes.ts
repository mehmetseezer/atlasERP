import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import InvoiceController from './controllers/invoice_controller.ts'
import InvoicingSettingsController from './controllers/invoicing_settings_controller.ts'

export default function invoicingRoutes() {
  router
    .group(() => {
      // 📊 Finansal Gösterge Paneli
      router.get('/', [InvoiceController, 'overview']).as('invoicing.overview')

      // 📄 Müşteri & Tedarikçi Faturaları
      router.get('/invoices', [InvoiceController, 'invoices']).as('invoicing.invoices')
      router.get('/bills', [InvoiceController, 'bills']).as('invoicing.bills')

      // ➕ Yeni Fatura
      router.get('/create', [InvoiceController, 'create']).as('invoicing.create')
      router.post('/', [InvoiceController, 'store']).as('invoicing.store')

      // 🔍 Fatura Detayı & Aksiyonlar
      router.get('/:id', [InvoiceController, 'show']).as('invoicing.show')
      router.post('/:id/pay', [InvoiceController, 'pay']).as('invoicing.pay')
      router.post('/:id/cancel', [InvoiceController, 'cancel']).as('invoicing.cancel')

      // ⚡ SO & PO'dan Tek Tık Fatura Üretme Rotaları
      router.post('/from-sales/:id', [InvoiceController, 'createFromSalesOrder']).as('invoicing.from_sales')
      router.post('/from-purchase/:id', [InvoiceController, 'createFromPurchaseOrder']).as('invoicing.from_purchase')

      // ⚙️ Ayarlar
      router.get('/settings', [InvoicingSettingsController, 'index']).as('invoicing.settings')
      router.post('/settings', [InvoicingSettingsController, 'update']).as('invoicing.settings.update')
    })
    .prefix('/invoicing')
    .use(middleware.auth())
}
