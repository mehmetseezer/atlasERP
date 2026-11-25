import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import ProductTemplate from '../../addons/product/models/product_template.ts'
import Bom from '../../addons/mrp/models/bom.ts'
import BomLine from '../../addons/mrp/models/bom_line.ts'
import mrpService from '../../addons/mrp/services/mrp_service.ts'
import PaymentTerm from '../../addons/invoicing/models/payment_term.ts'
import PaymentTermLine from '../../addons/invoicing/models/payment_term_line.ts'
import invoicingService from '../../addons/invoicing/services/invoicing_service.ts'
import ProductPricelist from '../../addons/product/models/product_pricelist.ts'
import PricelistItem from '../../addons/product/models/pricelist_item.ts'
import pricelistService from '../../addons/product/services/pricelist_service.ts'
import HelpdeskTicket from '../../addons/helpdesk/models/helpdesk_ticket.ts'
import helpdeskService from '../../addons/helpdesk/services/helpdesk_service.ts'
import stockService from '../../addons/stock/services/stock_service.ts'
import StockController from '../../addons/stock/controllers/stock_controller.ts'

test.group(
  '🏛️ Odoo Functional Parity Phase 4 (Enterprise Capabilities & Advanced Workflows)',
  () => {
    test('P4.1: MRP Kit BoM (Phantom BoM) dynamically explodes sales items into component parts', async ({
      assert,
    }) => {
      // 1. Kit Ürün ve Alt Bileşenlerini Oluştur
      const compA = await ProductTemplate.create({
        name: `Bileşen A (Sensör Modülü) ${Date.now()}`,
        type: 'storable',
        status: 'active',
        price: 100,
      })

      const compB = await ProductTemplate.create({
        name: `Bileşen B (Kablo Seti) ${Date.now()}`,
        type: 'storable',
        status: 'active',
        price: 50,
      })

      const kitProduct = await ProductTemplate.create({
        name: `Akıllı Termostat Kiti ${Date.now()}`,
        type: 'storable',
        status: 'active',
        price: 500,
      })

      // 2. Kit Tipi Reçete (BoM) Tanımla: 1 Kit = 2 x Bileşen A + 3 x Bileşen B
      const kitBom = await Bom.create({
        code: `BOM-KIT-${Date.now()}`,
        productId: kitProduct.id,
        productQty: 1,
        name: 'Akıllı Termostat Satış Kiti Reçetesi',
        type: 'kit',
      })

      await BomLine.create({
        bomId: kitBom.id,
        productId: compA.id,
        productName: compA.name,
        qty: 2,
      })

      await BomLine.create({
        bomId: kitBom.id,
        productId: compB.id,
        productName: compB.name,
        qty: 3,
      })

      // 3. 5 Adet Kit Satışı için Bileşen Patlatma (Explosion) Testi
      const explosion = await mrpService.explodeKitComponents(kitProduct.id, 5)

      assert.isTrue(explosion.isKit)
      assert.equal(explosion.components.length, 2)

      const expA = explosion.components.find((c) => c.productId === compA.id)
      const expB = explosion.components.find((c) => c.productId === compB.id)

      assert.isDefined(expA)
      assert.isDefined(expB)
      assert.equal(expA!.qty, 10) // 5 kit * 2 adet = 10 adet
      assert.equal(expB!.qty, 15) // 5 kit * 3 adet = 15 adet
    })

    test('P4.2: Invoicing Multi-Line Payment Term Schedule computes exact installment dates and amounts', async ({
      assert,
    }) => {
      // 1. Karmaşık Vade Şablonu: %30 Peşin (0 Gün) + %70 60 Gün Vadeli
      const term = await PaymentTerm.create({
        name: `Kurumsal Vade Planı (%30 Peşin + %70 60G) ${Date.now()}`,
        code: `TERM-${Date.now()}`,
        isActive: true,
      })

      await PaymentTermLine.create({
        paymentTermId: term.id,
        valueType: 'percent',
        value: 30,
        days: 0,
      })

      await PaymentTermLine.create({
        paymentTermId: term.id,
        valueType: 'balance',
        value: 0,
        days: 60,
      })

      // 2. 100.000 TL Fatura Tutarı İçin Vade Matrisini Hesapla
      const baseDate = DateTime.fromISO('2026-09-01T00:00:00')
      const schedule = await invoicingService.computePaymentSchedule(100000, term.id, baseDate)

      assert.equal(schedule.totalAmount, 100000)
      assert.equal(schedule.installments.length, 2)

      // Taksit 1: 30.000 TL (2026-09-01)
      const inst1 = schedule.installments[0]
      assert.equal(inst1.amount, 30000)
      assert.equal(inst1.percent, 30)
      assert.equal(inst1.dueDate, '2026-09-01')

      // Taksit 2: 70.000 TL (2026-10-31 = +60 gün)
      const inst2 = schedule.installments[1]
      assert.equal(inst2.amount, 70000)
      assert.equal(inst2.percent, 70)
      assert.equal(inst2.dueDate, '2026-10-31')
      assert.equal(schedule.finalDueDate, '2026-10-31')
    })

    test('P4.3: Sales Pricelist & Tiered Pricing Matrix applies quantity discounts and specific rules', async ({
      assert,
    }) => {
      const product = await ProductTemplate.create({
        name: `Özel Fiyatlandırma Ürünü ${Date.now()}`,
        type: 'storable',
        status: 'active',
        price: 1000, // Liste Fiyatı: 1.000 TL
      })

      // 1. Fiyat Listesi Oluştur
      const pricelist = await ProductPricelist.create({
        name: `Toptan Bayi Fiyat Listesi ${Date.now()}`,
        currency: 'TRY',
        discountPolicy: 'with_discount',
        isActive: true,
      })

      // Kural 1: 1-9 adet arası -> Sabit 900 TL
      await PricelistItem.create({
        pricelistId: pricelist.id,
        productId: product.id,
        minQuantity: 1,
        computePrice: 'fixed',
        fixedPrice: 900,
        percentDiscount: 0,
      })

      // Kural 2: 10+ adet -> %20 İskonto (800 TL)
      await PricelistItem.create({
        pricelistId: pricelist.id,
        productId: product.id,
        minQuantity: 10,
        computePrice: 'percentage',
        fixedPrice: 0,
        percentDiscount: 20,
      })

      // Test A: 5 Adet Siparişte (Kural 1 devrede)
      const resLow = await pricelistService.calculateUnitPrice(pricelist.id, product.id, 5, 1000)
      assert.equal(resLow.unitPrice, 900)
      assert.equal(resLow.discount, 100)

      // Test B: 15 Adet Siparişte (Kural 2 devrede - %20 İskonto)
      const resHigh = await pricelistService.calculateUnitPrice(pricelist.id, product.id, 15, 1000)
      assert.equal(resHigh.unitPrice, 800)
      assert.equal(resHigh.discount, 200)
      assert.equal(resHigh.percentDiscount, 20)
    })

    test('P4.4: Helpdesk SLA Escalation Engine detects deadline breaches and escalates tickets to Urgent', async ({
      assert,
    }) => {
      const defaultStage = await helpdeskService.getDefaultStage()

      // 1. Süresi geçmiş bir açık bilet oluştur (Deadline: 2 saat önce)
      const expiredTicket = await HelpdeskTicket.create({
        code: `TCK-SLA-${Date.now()}`,
        title: 'Kritik Sistem Kesintisi Test Bileti',
        priority: 'medium',
        stageId: defaultStage.id,
        responseDeadline: DateTime.now().minus({ hours: 2 }),
        resolveDeadline: DateTime.now().plus({ hours: 10 }),
        isEscalated: false,
      })

      // 2. SLA Eskalasyon Motorunu Tetikle
      const escalationResult = await helpdeskService.checkAndEscalateSlaViolations()

      assert.isAbove(escalationResult.escalatedCount, 0)

      await expiredTicket.refresh()
      assert.isTrue(expiredTicket.isEscalated)
      assert.equal(expiredTicket.priority, 'urgent')
      assert.isNotNull(expiredTicket.escalatedAt)
    })

    test('P4.5: Stock Multi-Step Routes (2-Step Pick + Ship) automates sequential logistics transfers', async ({
      assert,
    }) => {
      const product = await ProductTemplate.create({
        name: `2-Kademeli Lojistik Ürünü ${Date.now()}`,
        type: 'storable',
        status: 'active',
        price: 2500,
      })

      const orderRef = `SO-LOGISTICS-${Date.now()}`

      // 1. 2-Aşamalı Rota Transferlerini Başlat
      const { pickTransfer, shipTransfer } = await stockService.createTwoStepDeliveryRoute({
        productId: product.id,
        productName: product.name,
        quantity: 5,
        orderRef,
      })

      assert.equal(pickTransfer.stepType, 'pick')
      assert.equal(pickTransfer.status, 'ready')
      assert.equal(shipTransfer.stepType, 'ship')
      assert.equal(shipTransfer.status, 'waiting') // Henüz Pick tamamlanmadığı için bekliyor
      assert.equal(shipTransfer.parentTransferId, pickTransfer.id)
      assert.equal(pickTransfer.nextTransferId, shipTransfer.id)

      // 2. Pick Transferini Tamamla (Validate)
      const stockController = new StockController()
      const sessionMessages: Record<string, string> = {}
      const mockContext: any = {
        params: { id: pickTransfer.id },
        request: {
          input: () => undefined,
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

      await stockController.validateTransfer(mockContext)

      await pickTransfer.refresh()
      assert.equal(pickTransfer.status, 'done')

      // 3. Sıradaki Ship Transferinin otomatik 'ready' durumuna geçtiğini doğrula!
      await shipTransfer.refresh()
      assert.equal(shipTransfer.status, 'ready')
    })
  }
)
