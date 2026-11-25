import { test } from '@japa/runner'
import ProductTemplate from '../../addons/product/models/product_template.ts'
import Contact from '../../addons/contacts/models/contact.ts'
import StockLocation from '../../addons/stock/models/stock_location.ts'
import StockOrderpoint from '../../addons/stock/models/stock_orderpoint.ts'
import StockTransfer from '../../addons/stock/models/stock_transfer.ts'
import StockPickingBatch from '../../addons/stock/models/stock_picking_batch.ts'
import Invoice from '../../addons/invoicing/models/invoice.ts'
import BankStatementLine from '../../addons/invoicing/models/bank_statement_line.ts'
import AccountReconcileModel from '../../addons/invoicing/models/account_reconcile_model.ts'
import AccountAccount from '../../addons/invoicing/models/account_account.ts'
import QualityPoint from '../../addons/quality/models/quality_point.ts'
import SaleSubscription from '../../addons/sales/models/sale_subscription.ts'
import procurementService from '../../addons/stock/services/procurement_service.ts'
import bankReconciliationService from '../../addons/invoicing/services/bank_reconciliation_service.ts'
import batchPickingService from '../../addons/stock/services/batch_picking_service.ts'
import qualityGateService from '../../addons/quality/services/quality_gate_service.ts'
import subscriptionService from '../../addons/sales/services/subscription_service.ts'
import stockService from '../../addons/stock/services/stock_service.ts'
import generalLedgerService from '../../addons/invoicing/services/general_ledger_service.ts'
import { DateTime } from 'luxon'

test.group(
  '🏛️ Odoo Functional Parity Phase 7 (Reordering, Bank Recon, Batch Picking, Quality Gates & Subscriptions)',
  () => {
    /**
     * --------------------------------------------------------------------------------
     * P7.1: Reordering Rules & Decoupled Route Resolver (stock.warehouse.orderpoint)
     * --------------------------------------------------------------------------------
     */
    test('P7.1: Reordering Rules and Route Resolver automatically generate purchase RFQ and prevent duplicates', async ({
      assert,
    }) => {
      const timestamp = Date.now()

      // 1. Tedarikçi ve Ürün Oluştur
      const supplier = await Contact.create({
        name: `Reorder Tedarikçi ${timestamp}`,
        isSupplier: true,
        email: `reorder_sup_${timestamp}@atlas.test`,
      })

      const product = await ProductTemplate.create({
        name: `Reorder Test Ürünü ${timestamp}`,
        type: 'storable',
        status: 'active',
        price: 100,
        cost: 60,
      })

      const internalLoc = await StockLocation.query().where('type', 'internal').first()

      // 2. Reordering Kuralı Tanımla: Min: 10, Max: 50, Multiple: 5
      await StockOrderpoint.create({
        productId: product.id,
        locationId: internalLoc ? internalLoc.id : null,
        minQty: 10,
        maxQty: 50,
        qtyMultiple: 5,
        leadDays: 3,
        autoTrigger: true,
        supplierId: supplier.id,
      })

      // 3. Procurement Planlayıcısını Çalıştır
      const runResult = await procurementService.runReorderingScheduler()
      assert.isTrue(runResult.triggeredCount >= 1)

      const productDetail = runResult.details.find((d) => d.productName === product.name)
      assert.isDefined(productDetail)
      assert.equal(productDetail?.route, 'buy')
      assert.equal(productDetail?.orderQty, 50) // (50 - 0) = 50 (5'in tam katı)

      // 4. İkinci çalıştırmada Sanal Stok Incoming (50) olduğu için (Sanal Stok = 50 >= Min: 10) mükerrer sipariş açmamalı
      const secondRun = await procurementService.runReorderingScheduler()
      const secondDetail = secondRun.details.find((d) => d.productName === product.name)
      assert.isUndefined(
        secondDetail,
        'Sanal stok eşik üstünde olduğu için mükerrer sipariş açılmamalı'
      )
    })

    /**
     * --------------------------------------------------------------------------------
     * P7.2: Bank Reconciliation Engine with Rule-based Write-off & Balanced Journal
     * --------------------------------------------------------------------------------
     */
    test('P7.2: Bank statement matching reconciles invoice with bank fee write-off and balances double-entry ledger', async ({
      assert,
    }) => {
      await generalLedgerService.ensureDefaultAccounts()
      const timestamp = Date.now()

      const customer = await Contact.create({
        name: `Banka Müşterisi ${timestamp}`,
        isCustomer: true,
      })

      // 1. 10.000 TL Satış Faturası Oluştur & Onayla
      const { default: invoicingService } =
        await import('../../addons/invoicing/services/invoicing_service.ts')
      const invoice = await invoicingService.createInvoice({
        type: 'out_invoice',
        contactId: customer.id,
        date: '2026-08-01',
        dueDate: '2026-08-31',
        lines: [
          {
            name: 'Danışmanlık Hizmeti',
            quantity: 1,
            unitPrice: 10000,
            taxRate: 0,
          },
        ],
      })
      await invoicingService.postInvoice(invoice.id)

      // 2. Banka Masrafı / Write-off Kural Modeli Oluştur
      const feeAccount =
        (await AccountAccount.findBy('code', '653')) || (await AccountAccount.findBy('code', '770'))
      const reconcileModel = await AccountReconcileModel.create({
        name: 'Banka Komisyon Tolerans Kuralı',
        ruleType: 'writeoff_rule',
        matchType: 'tolerance',
        toleranceAmount: 500,
        writeOffAccountId: feeAccount ? feeAccount.id : null,
        autoValidate: true,
      })
      assert.isNotNull(reconcileModel.id)

      // 3. Banka Ekstresi Oluştur (9.800 TL net havale geldi, 200 TL banka masraf kesintisi)
      const statement = await bankReconciliationService.createStatement({
        name: `GARANTI-EXT-${timestamp}`,
        date: '2026-08-05',
        lines: [
          {
            date: '2026-08-05',
            paymentRef: `Havale Ref: ${invoice.ref}`,
            partnerName: customer.name,
            amount: 9800,
          },
        ],
      })

      const lines = await BankStatementLine.query().where('statement_id', statement.id)
      assert.equal(lines.length, 1)

      // 4. Akıllı Eşleştirme Önerisi ve Write-off ile Mutabakatı Gerçekleştir
      const suggestions = await bankReconciliationService.findMatchingSuggestions(lines[0])
      assert.isTrue(suggestions.length > 0)
      assert.equal(suggestions[0].invoice.id, invoice.id)
      assert.equal(suggestions[0].suggestedWriteOff, 200)

      await bankReconciliationService.reconcileWithInvoice(lines[0].id, invoice.id, {
        writeOffAccountId: feeAccount ? feeAccount.id : null,
        writeOffAmount: 200,
        writeOffNotes: 'Banka EFT komisyonu write-off',
      })

      // 5. Doğrulama: Fatura tamamen kapandı mı ve ekstre mutabık mı?
      const updatedInvoice = await Invoice.findOrFail(invoice.id)
      assert.equal(updatedInvoice.paymentState, 'paid')
      assert.equal(Number(updatedInvoice.amountResidual), 0)

      const updatedLine = await BankStatementLine.findOrFail(lines[0].id)
      assert.isTrue(updatedLine.isReconciled)

      // Yevmiye Borç = Alacak Denge Kontrolü
      const trialBalance = await generalLedgerService.getTrialBalance()
      assert.isTrue(
        trialBalance.isBalanced,
        'Genel mizan borç ve alacak toplamları tam dengede olmalı'
      )
    })

    /**
     * --------------------------------------------------------------------------------
     * P7.3: Batch & Wave Picking with Failure Isolation (stock.picking.batch)
     * --------------------------------------------------------------------------------
     */
    test('P7.3: Batch picking groups multiple stock transfers and validates with failure isolation', async ({
      assert,
    }) => {
      const timestamp = Date.now()
      const sysLocs = await stockService.getSystemLocations()

      const prodA = await ProductTemplate.create({
        name: `Batch Ürün A ${timestamp}`,
        type: 'storable',
        status: 'active',
        price: 50,
      })

      const prodB = await ProductTemplate.create({
        name: `Batch Ürün B ${timestamp}`,
        type: 'storable',
        status: 'active',
        price: 80,
      })

      // 2 ayrı transfer oluştur
      const trf1 = await stockService.createTransfer({
        sourceLocationId: sysLocs.internal.id,
        destLocationId: sysLocs.customer.id,
        productId: prodA.id,
        quantity: 5,
      })

      const trf2 = await stockService.createTransfer({
        sourceLocationId: sysLocs.internal.id,
        destLocationId: sysLocs.customer.id,
        productId: prodB.id,
        quantity: 10,
      })

      // 1. Batch Oluştur ve Transferleri Ekle
      const batch = await batchPickingService.createBatch({
        name: `BATCH-TEST-${timestamp}`,
        pickingType: 'delivery',
        transferIds: [trf1.id, trf2.id],
      })
      assert.equal(batch.state, 'draft')

      // 2. Toplu Doğrulama (Batch Validation) Yürüt
      const validationResult = await batchPickingService.validateBatch(batch.id)
      assert.equal(validationResult.totalTransfers, 2)
      assert.equal(validationResult.successfulCount, 2)
      assert.isTrue(validationResult.isBatchCompleted)

      // Batch durumu 'done' olmalı
      const updatedBatch = await StockPickingBatch.findOrFail(batch.id)
      assert.equal(updatedBatch.state, 'done')

      const updatedTrf1 = await StockTransfer.findOrFail(trf1.id)
      assert.equal(updatedTrf1.status, 'done')
    })

    /**
     * --------------------------------------------------------------------------------
     * P7.4: Quality Control Gate Hard Block (quality.point & quality.check)
     * --------------------------------------------------------------------------------
     */
    test('P7.4: Quality Gate strictly blocks transfer validation until quality check is marked PASS', async ({
      assert,
    }) => {
      const timestamp = Date.now()
      const sysLocs = await stockService.getSystemLocations()

      const product = await ProductTemplate.create({
        name: `Kalite Kapılı Ürün ${timestamp}`,
        type: 'storable',
        status: 'active',
        price: 250,
      })

      // 1. Zorunlu Kalite Kontrol Noktası Tanımla (Mal Kabul için)
      const point = await QualityPoint.create({
        code: `QCP-${timestamp.toString().slice(-6)}`,
        title: 'Hassas Mal Kabul Boyut & Görsel Muayenesi',
        productId: product.id,
        operationType: 'receipt',
        testType: 'pass_fail',
        team: 'IQC',
        frequency: 'all',
        randomPercentage: 100,
        active: true,
      })
      assert.isNotNull(point.id)

      // 2. Mal Kabul Transferi Oluştur (Tedarikçi -> Ana Depo)
      const transfer = await stockService.createTransfer({
        sourceLocationId: sysLocs.supplier.id,
        destLocationId: sysLocs.internal.id,
        productId: product.id,
        quantity: 20,
      })

      // 3. Kalite Kontrol yapılmadan doğrulamaya çalış ➔ Quality Gate Blokajı (Hard Reject) fırlatmalı!
      let blocked = false
      try {
        await stockService.validateTransfer(transfer.id)
      } catch (err: any) {
        blocked = true
        assert.include(err.message, 'Quality Gate Blokajı')
      }
      assert.isTrue(blocked, 'Kalite kontrolü olmadan transfer onaylanamamalı (Gate Blokajı)')

      // 4. Muayene Kaydı Aç ve FAIL yap ➔ Yine bloke olmalı
      const check = await qualityGateService.createCheckForProduct(product.id, 'Mal Kabul Testi', {
        pointId: point.id,
        operationType: 'receipt',
      })
      await qualityGateService.failCheck(check.id, 'Yüzeyde çizik ve tolerans aşımı')

      let failBlocked = false
      try {
        await stockService.validateTransfer(transfer.id)
      } catch (err: any) {
        failBlocked = true
        assert.include(err.message, 'FAIL')
      }
      assert.isTrue(failBlocked, 'Kalite muayenesi FAIL olduğunda sevk/kabul bloke edilmeli')

      // 5. Muayene düzeltilip PASS verildiğinde ➔ Quality Gate açılır ve transfer başarıyla sevk edilir!
      await qualityGateService.passCheck(check.id, 'Baş Mühendis')
      const completedTransfer = await stockService.validateTransfer(transfer.id)
      assert.equal(completedTransfer.status, 'done')
    })

    /**
     * --------------------------------------------------------------------------------
     * P7.5: Recurring Subscriptions, MRR/ARR & Automated Billing Engine (sale.subscription)
     * --------------------------------------------------------------------------------
     */
    test('P7.5: Recurring sales subscription calculates MRR/ARR and generates periodic invoices without duplicates', async ({
      assert,
    }) => {
      const timestamp = Date.now()

      const customer = await Contact.create({
        name: `Abonelik Müşterisi ${timestamp}`,
        isCustomer: true,
      })

      const saasProduct = await ProductTemplate.create({
        name: `Enterprise Cloud Plan ${timestamp}`,
        type: 'service',
        status: 'active',
        price: 5000,
      })

      // 1. Aylık Abonelik Sözleşmesi Oluştur (Aylık 5.000 TL * 2 Lisans = 10.000 TL/Ay)
      const subscription = await subscriptionService.createSubscription({
        customerId: customer.id,
        planName: 'Enterprise SaaS Aboneliği',
        recurringInterval: 'month',
        startDate: '2026-08-01',
        lines: [
          {
            productId: saasProduct.id,
            qty: 2,
            unitPrice: 5000,
          },
        ],
      })

      assert.equal(subscription.status, 'draft')
      assert.equal(Number(subscription.recurringAmount), 10000)

      // 2. Aktifleştir & MRR / ARR Analitiğini Kontrol Et
      await subscriptionService.activateSubscription(subscription.id)
      const metrics = await subscriptionService.getMetrics()
      assert.isTrue(metrics.totalMRR >= 10000)
      assert.isTrue(metrics.totalARR >= 120000)

      // 3. Periyodik Faturalama Motorunu Çalıştır (Hedef Tarih: 2026-08-01)
      const billingResult = await subscriptionService.processRecurringBilling('2026-08-01')
      assert.isTrue(billingResult.processedCount >= 1)

      const subInvoice = billingResult.createdInvoices.find(
        (i) => i.subscriptionCode === subscription.code
      )
      assert.isDefined(subInvoice)
      assert.equal(subInvoice?.amount, 10000)

      // 4. Abonelik bir sonraki döneme (+1 ay -> 2026-09-01) ilerletilmiş olmalı
      const updatedSub = await SaleSubscription.findOrFail(subscription.id)
      const nextDate = DateTime.fromJSDate(new Date(updatedSub.nextInvoiceDate as any)).toISODate()
      assert.equal(nextDate, '2026-09-01')

      // 5. İkinci çalıştırmada (aynı tarih 2026-08-01 için) mükerrer fatura üretilmemeli (Idempotency)
      const secondBilling = await subscriptionService.processRecurringBilling('2026-08-01')
      const secondSubInv = secondBilling.createdInvoices.find(
        (i) => i.subscriptionCode === subscription.code
      )
      assert.isUndefined(secondSubInv, 'Aynı fatura dönemi için mükerrer fatura kesilmemeli')
    })
  }
)
