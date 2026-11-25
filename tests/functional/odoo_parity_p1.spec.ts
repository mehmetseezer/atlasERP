import { test } from '@japa/runner'
import ProductTemplate from '../../addons/product/models/product_template.ts'
import StockLocation from '../../addons/stock/models/stock_location.ts'
import StockQuant from '../../addons/stock/models/stock_quant.ts'
import stockQuantService from '../../addons/stock/services/stock_quant_service.ts'
import ManufacturingOrder from '../../addons/mrp/models/manufacturing_order.ts'
import ManufacturingOrderLine from '../../addons/mrp/models/manufacturing_order_line.ts'
import mrpService from '../../addons/mrp/services/mrp_service.ts'
import PurchaseOrder from '../../addons/purchase/models/purchase_order.ts'
import PurchaseOrderLine from '../../addons/purchase/models/purchase_order_line.ts'
import PurchaseController from '../../addons/purchase/controllers/purchase_controller.ts'
import Contact from '../../addons/contacts/models/contact.ts'
import Currency from '../../addons/base/models/currency.ts'
import QualityCheck from '../../addons/quality/models/quality_check.ts'
import QualityController from '../../addons/quality/controllers/quality_controller.ts'
import PosSession from '../../addons/pos/models/pos_session.ts'
import PosOrder from '../../addons/pos/models/pos_order.ts'
import PosOrderLine from '../../addons/pos/models/pos_order_line.ts'
import generalLedgerService from '../../addons/invoicing/services/general_ledger_service.ts'

test.group('🏛️ Odoo Functional Parity Phase 2 (P1: Business Workflows)', () => {
  test('P1.1: MRP Component reservation, waiting_materials and complete production lifecycle', async ({
    assert,
  }) => {
    let internalLoc = await StockLocation.query().where('type', 'internal').first()
    if (!internalLoc) {
      internalLoc = await StockLocation.create({
        name: 'Ana Depo MRP',
        code: `WH-MRP-${Date.now()}`,
        type: 'internal',
        active: true,
      })
    }

    const rawMaterial = await ProductTemplate.create({
      name: `Alüminyum Profil P1 ${Date.now()}`,
      type: 'storable',
      status: 'active',
      cost: 50,
      price: 100,
    })

    const finishedProduct = await ProductTemplate.create({
      name: `Akıllı Termostat P1 ${Date.now()}`,
      type: 'storable',
      status: 'active',
      cost: 150,
      price: 350,
    })

    // 1. Üretim Emri Oluştur (1 adet nihai mamul için 2 adet hammadde gerekiyor)
    const mo = await ManufacturingOrder.create({
      ref: `MO-TEST-${Date.now()}`,
      productId: finishedProduct.id,
      productQty: 1,
      orderDate: '2026-09-04',
      status: 'draft',
    })

    await ManufacturingOrderLine.create({
      moId: mo.id,
      productId: rawMaterial.id,
      productName: rawMaterial.name,
      plannedQty: 2,
      consumedQty: 0,
    })

    // 2. Depoda hammadde yokken onayla -> 'waiting_materials' olmalı
    const resShortage = await mrpService.confirm(mo.id)
    assert.isTrue(resShortage.isWaitingMaterials)
    assert.equal(resShortage.mo.status, 'waiting_materials')

    // 3. Depoya 10 adet hammadde girişi yap (StockQuant)
    await StockQuant.create({
      productId: rawMaterial.id,
      locationId: internalLoc.id,
      quantity: 10,
      reservedQuantity: 0,
    })

    // 4. Şimdi tekrar onayla -> 'confirmed' olmalı ve 2 adet rezerve edilmeli
    const resConfirmed = await mrpService.confirm(mo.id)
    assert.isFalse(resConfirmed.isWaitingMaterials)
    assert.equal(resConfirmed.mo.status, 'confirmed')

    const availableAfterRes = await stockQuantService.getAvailableQuantity(
      rawMaterial.id,
      internalLoc.id
    )
    assert.equal(availableAfterRes, 8) // 10 - 2 rezerve

    // 5. Üretimi tamamla (produce)
    const producedMo = await mrpService.produce(mo.id)
    assert.equal(producedMo.status, 'done')

    // 6. Sonuç Kontrolü: Hammadde stoktan düştü (8 adet kaldı), Mamul stoğa girdi (1 adet)
    const rawOnHand = await stockQuantService.getOnHandQuantity(rawMaterial.id, internalLoc.id)
    assert.equal(rawOnHand, 8)

    const fgOnHand = await stockQuantService.getOnHandQuantity(finishedProduct.id, internalLoc.id)
    assert.equal(fgOnHand, 1)
  })

  test('P1.2: Purchase approval matrix enforces manager approval for orders >= 50.000 TL', async ({
    assert,
  }) => {
    let supplier = await Contact.query().where('is_supplier', true).first()
    if (!supplier) {
      supplier = await Contact.create({
        name: 'Tedarikçi P1',
        isSupplier: true,
        email: 'tedarikci-p1@atlas.test',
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
      name: `Satınalma Ürünü P1 ${Date.now()}`,
      type: 'storable',
      status: 'active',
      cost: 1000,
    })

    // 1. 75.000 TL tutarında Satınalma Siparişi oluştur (Draft)
    const po = await PurchaseOrder.create({
      ref: `PO-TEST-APPR-${Date.now()}`,
      supplierId: supplier.id,
      orderDate: '2026-09-04',
      status: 'draft',
      currencyId: currency.id,
      currencyRate: 1,
      totalAmount: 75000,
      amountTotalCurrency: 75000,
    })

    await PurchaseOrderLine.create({
      purchaseOrderId: po.id,
      productId: product.id,
      productName: product.name,
      qty: 75,
      unitPrice: 1000,
      subtotal: 75000,
    })

    const controller = new PurchaseController()
    const sessionMessages: Record<string, string> = {}
    const mockContext: any = {
      params: { id: po.id },
      response: {
        redirect: (path?: string) => ({ back: () => {}, toPath: () => path }),
      },
      session: {
        flash: (type: string, msg: string) => {
          sessionMessages[type] = msg
        },
      },
    }

    // 2. Draft iken onayla -> 50.000 TL üstü olduğu için 'to_approve' durumuna geçmeli
    await controller.confirm(mockContext)
    await po.refresh()
    assert.equal(po.status, 'to_approve')
    assert.include(sessionMessages['warning'] || '', 'Yönetici Onayı Bekliyor')

    // 3. Yönetici onayını ver (to_approve -> confirmed)
    sessionMessages['warning'] = ''
    await controller.confirm(mockContext)
    await po.refresh()
    assert.equal(po.status, 'confirmed')
    assert.include(sessionMessages['success'] || '', 'ürünler depoya kabul edildi')
  })

  test('P1.3: Quality check failure sets fail status with reasons', async ({ assert }) => {
    const product = await ProductTemplate.create({
      name: `Kalite Test Ürünü P1 ${Date.now()}`,
      type: 'storable',
      status: 'active',
      price: 100,
    })

    const qc = await QualityCheck.create({
      code: `QC-TEST-${Date.now()}`,
      productId: product.id,
      title: 'Giriş Tolerans Muayenesi',
      operationType: 'receipt',
      testType: 'pass_fail',
      status: 'none',
    })

    const controller = new QualityController()
    const sessionMessages: Record<string, string> = {}
    const mockContext: any = {
      params: { id: qc.id },
      request: {
        input: (key: string) => {
          if (key === 'failure_reason') return 'Yüzey çizikleri ve mikrometre tolerans dışı'
          return null
        },
      },
      response: {
        redirect: (path?: string) => ({ back: () => {}, toPath: () => path }),
      },
      session: {
        flash: (type: string, msg: string) => {
          sessionMessages[type] = msg
        },
      },
    }

    await controller.fail(mockContext)
    await qc.refresh()

    assert.equal(qc.status, 'fail')
    assert.equal(qc.failureReason, 'Yüzey çizikleri ve mikrometre tolerans dışı')
  })

  test('P1.4: POS Session close with cash difference posts 689/679 entries and balances double-entry journal', async ({
    assert,
  }) => {
    const { DateTime } = await import('luxon')
    // 1. Kasa oturumu aç ve satış oluştur
    const posSession = await PosSession.create({
      name: `POS-TEST-${Date.now()}`,
      cashierName: 'Kasiyer Test P1',
      openingCash: 1000,
      closingCash: 1250, // Beklenen: 1000 + 300 = 1300, Sayılan: 1250 -> Kasa Noksanı = -50 TL
      totalSales: 300,
      status: 'closed',
      openedAt: DateTime.now(),
      closedAt: DateTime.now(),
    })

    const order = await PosOrder.create({
      ref: `POS-ORD-${Date.now()}`,
      sessionId: posSession.id,
      totalAmount: 300,
      paymentMethod: 'cash',
      amountTendered: 300,
      amountChange: 0,
      status: 'paid',
      orderDate: '2026-09-04',
    })

    await PosOrderLine.create({
      orderId: order.id,
      productName: 'Perakende Ürün',
      qty: 1,
      unitPrice: 300,
      subtotal: 300,
      taxAmount: 50,
    })

    // 2. Muhasebe yevmiye fişini kes
    const journalEntry = await generalLedgerService.createJournalFromPosSession(posSession.id)
    assert.isNotNull(journalEntry)

    // 3. Yevmiye fişinin borç-alacak dengesini ve 689 Kasa Noksanı kaydını doğrula
    await journalEntry!.load('items')
    const totalDebit = journalEntry!.items.reduce((s, i) => s + Number(i.debit), 0)
    const totalCredit = journalEntry!.items.reduce((s, i) => s + Number(i.credit), 0)

    assert.isTrue(Math.abs(totalDebit - totalCredit) < 0.01)

    const shortageItem = journalEntry!.items.find(
      (i) => i.name.includes('Kasa Sayım Noksanı') && Number(i.debit) === 50
    )
    assert.isDefined(shortageItem)
  })
})
