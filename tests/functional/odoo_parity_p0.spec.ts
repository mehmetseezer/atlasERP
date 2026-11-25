import { test } from '@japa/runner'
import ProductTemplate from '../../addons/product/models/product_template.ts'
import StockLocation from '../../addons/stock/models/stock_location.ts'
import StockQuant from '../../addons/stock/models/stock_quant.ts'
import stockQuantService from '../../addons/stock/services/stock_quant_service.ts'
import StockTransfer from '../../addons/stock/models/stock_transfer.ts'
import StockController from '../../addons/stock/controllers/stock_controller.ts'
import SalesOrder from '../../addons/sales/models/sales_order.ts'
import SalesOrderLine from '../../addons/sales/models/sales_order_line.ts'
import SalesOrderController from '../../addons/sales/controllers/sales_order_controller.ts'
import Contact from '../../addons/contacts/models/contact.ts'
import Currency from '../../addons/base/models/currency.ts'

test.group('🏛️ Odoo Functional Parity Phase 1 (P0: Core Correctness)', () => {
  test('P0.1: StockQuant atomic reservation and availability checking works with full integrity', async ({
    assert,
  }) => {
    // 1. Lokasyon ve ürün hazırla
    let internalLoc = await StockLocation.query().where('type', 'internal').first()
    if (!internalLoc) {
      internalLoc = await StockLocation.create({
        name: 'Ana Depo (Test P0)',
        code: 'WH-TEST-P0',
        type: 'internal',
        active: true,
      })
    }

    const product = await ProductTemplate.create({
      name: 'Atomik Test Ürünü P0',
      type: 'storable',
      status: 'active',
      price: 150,
      cost: 80,
    })

    // 2. Başlangıç Quant kaydı oluştur (10 adet On-Hand)
    const quant = await StockQuant.create({
      productId: product.id,
      locationId: internalLoc.id,
      quantity: 10,
      reservedQuantity: 0,
    })

    assert.equal(quant.availableQuantity, 10)
    assert.equal(await stockQuantService.getOnHandQuantity(product.id, internalLoc.id), 10)
    assert.equal(await stockQuantService.getAvailableQuantity(product.id, internalLoc.id), 10)

    // 3. 6 adet rezerve et
    const res1 = await stockQuantService.reserve(product.id, internalLoc.id, 6)
    assert.isTrue(res1.success)
    assert.equal(res1.reserved, 6)
    assert.equal(res1.missing, 0)

    // Rezerve sonrası kullanılabilir miktar 4 olmalı
    assert.equal(await stockQuantService.getAvailableQuantity(product.id, internalLoc.id), 4)
    assert.equal(await stockQuantService.getOnHandQuantity(product.id, internalLoc.id), 10)

    // 4. 5 adet daha rezerve etmeye çalış (elde sadece 4 var -> başarısız olmalı ve eksik 1 bildirmeli)
    const res2 = await stockQuantService.reserve(product.id, internalLoc.id, 5)
    assert.isFalse(res2.success)
    assert.equal(res2.reserved, 4)
    assert.equal(res2.missing, 1)

    // 5. 2 adet rezervasyonu serbest bırak (Unreserve)
    const released = await stockQuantService.unreserve(product.id, internalLoc.id, 2)
    assert.equal(released, 2)
    assert.equal(await stockQuantService.getAvailableQuantity(product.id, internalLoc.id), 2)

    // 6. 8 adet rezerve stoğu sevkiyatla fiilen çık (applyMove)
    let customerLoc = await StockLocation.query().where('type', 'customer').first()
    if (!customerLoc) {
      customerLoc = await StockLocation.create({
        name: 'Müşteri Lokasyonu P0',
        code: 'CUST-TEST-P0',
        type: 'customer',
        active: true,
      })
    }

    await stockQuantService.applyMove({
      productId: product.id,
      sourceLocationId: internalLoc.id,
      destinationLocationId: customerLoc.id,
      quantity: 8,
      isReserved: true,
    })

    // Kalan fiziksel stok: 10 - 8 = 2 olmalı
    assert.equal(await stockQuantService.getOnHandQuantity(product.id, internalLoc.id), 2)
  })

  test('P0.2: Partial delivery automatically generates backorder StockTransfer linked by backorder_id', async ({
    assert,
  }) => {
    let internalLoc = await StockLocation.query().where('type', 'internal').first()
    let destLoc = await StockLocation.query()
      .where('type', 'internal')
      .whereNot('id', internalLoc!.id)
      .first()
    if (!destLoc) {
      destLoc = await StockLocation.create({
        name: 'Şube Depo P0',
        code: `WH-BR-${Date.now()}`,
        type: 'internal',
        active: true,
      })
    }

    const product = await ProductTemplate.create({
      name: `Backorder Test Ürünü ${Date.now()}`,
      type: 'storable',
      status: 'active',
      price: 200,
    })

    const trfRef = `TRF-BO-${Date.now()}`
    // 10 adetlik transfer oluştur
    const transfer = await StockTransfer.create({
      reference: trfRef,
      sourceLocationId: internalLoc!.id,
      destLocationId: destLoc.id,
      productId: product.id,
      quantity: 10,
      status: 'ready',
      scheduledDate: '2026-09-04',
    })

    const controller = new StockController()
    const sessionMessages: Record<string, string> = {}
    const mockContext: any = {
      params: { id: transfer.id },
      request: {
        input: (key: string) => {
          if (key === 'delivered_qty') return 6
          return null
        },
      },
      response: {
        redirect: () => ({ back: () => {}, toPath: () => {} }),
      },
      session: {
        flash: (type: string, msg: string) => {
          sessionMessages[type] = msg
        },
      },
    }

    await controller.validateTransfer(mockContext)

    // Orijinal transfer kontrolü: 6 adetle done olmalı
    await transfer.refresh()
    assert.equal(transfer.status, 'done')
    assert.equal(Number(transfer.quantity), 6)

    // Otomatik türetilen Backorder transferi kontrolü: 4 adetle ready ve backorder_id bağlı olmalı
    const backorder = await StockTransfer.query().where('backorder_id', transfer.id).first()
    assert.isNotNull(backorder)
    assert.equal(Number(backorder!.quantity), 4)
    assert.equal(backorder!.status, 'ready')
    assert.equal(backorder!.reference, `${trfRef}-BO`)
  })

  test('P0.3: Sales order delivered invoicing policy prevents invoicing undelivered quantities', async ({
    assert,
  }) => {
    let customer = await Contact.query().where('is_customer', true).first()
    if (!customer) {
      customer = await Contact.create({
        name: 'Test Müşteri P0',
        isCustomer: true,
        email: 'musteri-p0@atlas.test',
      })
    }

    let currency = await Currency.query().where('is_base', true).first()
    if (!currency) {
      currency = await Currency.create({
        code: 'TRY',
        name: 'Türk Lirası',
        symbol: '₺',
        rate: 1,
        isBase: true,
        isActive: true,
      })
    }

    const product = await ProductTemplate.create({
      name: `Faturalama Kuralı Test Ürünü ${Date.now()}`,
      type: 'storable',
      status: 'active',
      price: 500,
    })

    const soRef = `SO-INV-${Date.now()}`
    // 1. Satış siparişi oluştur (Draft)
    const order = await SalesOrder.create({
      ref: soRef,
      contactId: customer.id,
      orderDate: '2026-09-04',
      status: 'draft',
      currencyId: currency.id,
      currencyRate: 1,
      totalAmount: 1000,
      amountTotalCurrency: 1000,
    })

    const line = await SalesOrderLine.create({
      salesOrderId: order.id,
      productId: product.id,
      productName: product.name,
      qty: 2,
      unitPrice: 500,
      subtotal: 1000,
      qtyDelivered: 0,
      qtyInvoiced: 0,
      invoiceStatus: 'to_invoice',
    })

    const controller = new SalesOrderController()
    const sessionMessages: Record<string, string> = {}
    const mockContext: any = {
      params: { id: order.id },
      response: {
        redirect: (path?: string) => ({ back: () => {}, toPath: () => path }),
      },
      session: {
        flash: (type: string, msg: string) => {
          sessionMessages[type] = msg
        },
      },
    }

    // 2. Draft durumunda fatura oluşturulması engellenmeli
    await controller.createInvoice(mockContext)
    assert.include(sessionMessages['error'] || '', 'onaylanmış siparişler faturalandırılabilir')

    // 3. Siparişi onayla ve teslim edilen miktarı set et
    order.status = 'confirmed'
    await order.save()
    line.qtyDelivered = 2
    await line.save()

    // 4. Şimdi fatura oluştur
    await controller.createInvoice(mockContext)
    assert.isDefined(sessionMessages['success'])

    await line.refresh()
    assert.equal(Number(line.qtyInvoiced), 2)
    assert.equal(line.invoiceStatus, 'invoiced')

    // 5. Tekrar fatura oluşturmayı dene (kalan faturalanabilir miktar 0 olduğu için engellenmeli)
    sessionMessages['error'] = ''
    await controller.createInvoice(mockContext)
    assert.include(
      sessionMessages['error'] || '',
      'faturalandırılacak teslim edilmiş ürün bulunmamaktadır'
    )
  })
})
