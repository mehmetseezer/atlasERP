import { test } from '@japa/runner'
import SalesOrderController from '../../addons/sales/controllers/sales_order_controller.ts'
import InvoiceController from '../../addons/invoicing/controllers/invoice_controller.ts'
import SalesOrder from '../../addons/sales/models/sales_order.ts'
import SalesOrderLine from '../../addons/sales/models/sales_order_line.ts'
import Invoice from '../../addons/invoicing/models/invoice.ts'
import InvoiceLine from '../../addons/invoicing/models/invoice_line.ts'
import Contact from '../../addons/contacts/models/contact.ts'
import ProductTemplate from '../../addons/product/models/product_template.ts'
import Currency from '../../addons/base/models/currency.ts'
import stockService from '../../addons/stock/services/stock_service.ts'

test.group('Domain & Controller Integration (Step 4)', () => {
  test('D1: SalesOrderController.createInvoice uses line-level dynamic tax rates instead of hardcoded 20%', async ({
    assert,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const customer = await Contact.create({
      name: `Tax Customer ${suffix}`,
      isCustomer: true,
      email: `tax_${suffix}@atlas.test`,
    })

    let currency = await Currency.query().where('is_base', true).first()
    if (!currency) {
      currency = await Currency.create({
        code: 'TRY',
        name: 'Turkish Lira',
        symbol: '₺',
        rate: 1,
        isBase: true,
        isActive: true,
      })
    }

    const product = await ProductTemplate.create({
      name: `Reduced VAT Product ${suffix}`,
      type: 'storable',
      status: 'active',
      price: 1000,
    })

    const order = await SalesOrder.create({
      ref: `SO-TAX-${suffix}`,
      contactId: customer.id,
      orderDate: '2026-11-25',
      status: 'confirmed',
      state: 'confirmed',
      currencyId: currency.id,
      currencyRate: 1,
      totalAmount: 1000,
      amountTotalCurrency: 1000,
    })

    await SalesOrderLine.create({
      salesOrderId: order.id,
      productId: product.id,
      productName: product.name,
      qty: 1,
      qtyDelivered: 1,
      qtyInvoiced: 0,
      unitPrice: 1000,
      taxRate: 10, // %10 reduced VAT
      subtotal: 1000,
      invoiceStatus: 'to_invoice',
    })

    let redirectedTo = ''
    const controller = new SalesOrderController()
    await controller.createInvoice({
      params: { id: order.id },
      session: { flash: () => {} },
      response: {
        redirect: (url: string) => {
          redirectedTo = url
          return url
        },
      },
    } as any)

    assert.include(redirectedTo, '/invoicing/invoices/')
    const invoice = await Invoice.query().where('source_document', order.ref).firstOrFail()
    assert.equal(Number(invoice.untaxedAmount), 1000)
    assert.equal(Number(invoice.taxAmount), 100) // 10% instead of 20%
    assert.equal(Number(invoice.totalAmount), 1100)
  })

  test('D2: SalesOrderController.cancel blocks cancelling a locked sales order via StateMachine', async ({
    assert,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const customer = await Contact.create({
      name: `Lock Customer ${suffix}`,
      isCustomer: true,
    })

    const order = await SalesOrder.create({
      ref: `SO-LOCK-${suffix}`,
      contactId: customer.id,
      orderDate: '2026-11-25',
      status: 'done',
      state: 'locked',
      totalAmount: 500,
    })

    const flashed: Record<string, string> = {}
    const controller = new SalesOrderController()
    await controller.cancel({
      params: { id: order.id },
      session: {
        flash: (type: string, msg: string) => {
          flashed[type] = msg
        },
      },
      response: { redirect: () => null },
    } as any)

    await order.refresh()
    assert.equal(order.state, 'locked')
    assert.isDefined(flashed.error)
  })

  test('D3: StockService.recordMove rejects non-positive quantity and blocks negative stock when enforced', async ({
    assert,
  }) => {
    const sysLocs = await stockService.getSystemLocations()
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const product = await ProductTemplate.create({
      name: `Guard Product ${suffix}`,
      type: 'storable',
      status: 'active',
      price: 100,
    })

    // Reject zero/negative qty
    await assert.rejects(
      () =>
        stockService.recordMove({
          reference: `WH/TEST/${suffix}`,
          productId: product.id,
          productName: product.name,
          sourceLocationId: sysLocs.internal.id,
          destinationLocationId: sysLocs.customer.id,
          quantity: 0,
        }),
      'Stok hareket miktarı sıfırdan büyük olmalıdır.'
    )

    // Reject outgoing move exceeding available stock when enforceNoNegativeStock is enabled
    await assert.rejects(
      () =>
        stockService.recordMove({
          reference: `WH/OUT/${suffix}`,
          productId: product.id,
          productName: product.name,
          sourceLocationId: sysLocs.internal.id,
          destinationLocationId: sysLocs.customer.id,
          quantity: 5,
          enforceNoNegativeStock: true,
        }),
      /Yetersiz stok/
    )
  })

  test('D4: InvoiceController.sendToGib and syncGibStatus wire EInvoiceHubService over HTTP', async ({
    assert,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const customer = await Contact.create({
      name: `GIB HTTP Customer ${suffix}`,
      taxId: '1234567890',
      isCustomer: true,
    })

    const invoice = await Invoice.create({
      ref: `INV-HTTP-${suffix}`,
      type: 'out_invoice',
      contactId: customer.id,
      invoiceDate: '2026-11-25',
      status: 'posted',
      paymentState: 'not_paid',
      untaxedAmount: 500,
      taxAmount: 100,
      totalAmount: 600,
      amountResidual: 600,
      amountPaid: 0,
    })

    await InvoiceLine.create({
      invoiceId: invoice.id,
      productName: 'ERP Subscription License',
      qty: 1,
      unitPrice: 500,
      taxRate: 20,
      taxAmount: 100,
      subtotal: 500,
    })

    const controller = new InvoiceController()
    let sendPayload: any = null
    await controller.sendToGib({
      params: { id: invoice.id },
      request: {
        input: () => 'mock',
        header: () => 'application/json',
      },
      session: { flash: () => {} },
      response: {
        status: () => ({
          json: (body: any) => {
            sendPayload = body
            return body
          },
        }),
      },
    } as any)

    assert.isTrue(sendPayload.success)
    assert.isTrue(String(sendPayload.gibInvoiceNumber).startsWith('GIB'))

    let syncPayload: any = null
    await controller.syncGibStatus({
      params: { id: invoice.id },
      request: {
        input: () => 'mock',
        header: () => 'application/json',
      },
      session: { flash: () => {} },
      response: {
        status: () => ({
          json: (body: any) => {
            syncPayload = body
            return body
          },
        }),
      },
    } as any)

    assert.equal(syncPayload.status, 'approved')
  })
})
