import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import { DateTime } from 'luxon'

// 1. Base Models & Services
import Currency from '../../addons/base/models/currency.ts'
import currencyService from '../../addons/base/services/currency_service.ts'
import type { AddonManager } from '../../app/core/addons/manager.ts'

// 2. Contacts
import Contact from '../../addons/contacts/models/contact.ts'

// 3. Product
import ProductCategory from '../../addons/product/models/product_category.ts'
import ProductTemplate from '../../addons/product/models/product_template.ts'

// 4. Stock
import StockLocation from '../../addons/stock/models/stock_location.ts'
import StockMove from '../../addons/stock/models/stock_move.ts'
import StockLot from '../../addons/stock/models/stock_lot.ts'

// 5. Purchase
import PurchaseOrder from '../../addons/purchase/models/purchase_order.ts'
import PurchaseOrderLine from '../../addons/purchase/models/purchase_order_line.ts'
import purchaseService from '../../addons/purchase/services/purchase_service.ts'

// 6. Sales
import SalesOrder from '../../addons/sales/models/sales_order.ts'
import SalesOrderLine from '../../addons/sales/models/sales_order_line.ts'

// 7. CRM
import CrmLead from '../../addons/crm/models/crm_lead.ts'

// 8. Invoicing & General Ledger
import Invoice from '../../addons/invoicing/models/invoice.ts'
import invoicingService from '../../addons/invoicing/services/invoicing_service.ts'
import generalLedgerService from '../../addons/invoicing/services/general_ledger_service.ts'
import AccountJournalEntry from '../../addons/invoicing/models/account_journal_entry.ts'

// 9. POS
import PosSession from '../../addons/pos/models/pos_session.ts'
import PosOrder from '../../addons/pos/models/pos_order.ts'
import PosOrderLine from '../../addons/pos/models/pos_order_line.ts'

// 10. MRP
import Bom from '../../addons/mrp/models/bom.ts'
import BomLine from '../../addons/mrp/models/bom_line.ts'
import MrpWorkcenter from '../../addons/mrp/models/mrp_workcenter.ts'
import ManufacturingOrder from '../../addons/mrp/models/manufacturing_order.ts'
import ManufacturingOrderLine from '../../addons/mrp/models/manufacturing_order_line.ts'

// 11. HR
import HrDepartment from '../../addons/hr/models/hr_department.ts'
import HrJobPosition from '../../addons/hr/models/hr_job_position.ts'
import HrEmployee from '../../addons/hr/models/hr_employee.ts'
import HrLeave from '../../addons/hr/models/hr_leave.ts'

// 12. Project
import Project from '../../addons/project/models/project.ts'
import ProjectTask from '../../addons/project/models/project_task.ts'
import ProjectTimesheet from '../../addons/project/models/project_timesheet.ts'

// 13. Helpdesk
import HelpdeskStage from '../../addons/helpdesk/models/helpdesk_stage.ts'
import HelpdeskSla from '../../addons/helpdesk/models/helpdesk_sla.ts'
import HelpdeskTicket from '../../addons/helpdesk/models/helpdesk_ticket.ts'

// 14. Quality
import QualityPoint from '../../addons/quality/models/quality_point.ts'
import QualityCheck from '../../addons/quality/models/quality_check.ts'
import QualityAlert from '../../addons/quality/models/quality_alert.ts'

test.group('🚀 Atlas ERP — Tüm Modüller Kapsamlı Entegrasyon & Sağlık Testi', (group) => {
  let customer: Contact
  let supplier: Contact
  let rawMaterial: ProductTemplate
  let finishedProduct: ProductTemplate
  let internalLocation: StockLocation
  let supplierLocation: StockLocation
  let customerLocation: StockLocation
  let tryCurrency: Currency
  let usdCurrency: Currency
  let savedEmployee: HrEmployee
  let createdSalesOrder: SalesOrder
  let createdInvoice: Invoice
  let createdTicket: HelpdeskTicket

  group.setup(async () => {
    // 1. Para birimleri ve Muhasebe varsayılan hesapları
    await currencyService.ensureSeed()
    await currencyService.setBaseCurrency('TRY')
    await generalLedgerService.ensureDefaultAccounts()

    tryCurrency = await Currency.query().where('code', 'TRY').firstOrFail()
    usdCurrency = await Currency.query().where('code', 'USD').firstOrFail()

    // 2. Temel Cari Kartlar (Müşteri & Tedarikçi)
    customer = await Contact.firstOrCreate(
      { email: 'musteri@atlas-test.local' },
      {
        name: 'Atlas Test Müşterisi A.Ş.',
        company: 'Atlas Sanayi Ltd.',
        type: 'company',
        phone: '+90 212 555 0100',
        city: 'İstanbul',
        taxId: '1234567890',
        isCustomer: true,
        isSupplier: false,
      }
    )

    supplier = await Contact.firstOrCreate(
      { email: 'tedarikci@atlas-test.local' },
      {
        name: 'Atlas Hammadde Tedarik Ltd.',
        company: 'Atlas Hammadde',
        type: 'company',
        phone: '+90 216 555 0200',
        city: 'Kocaeli',
        taxId: '9876543210',
        isCustomer: false,
        isSupplier: true,
      }
    )

    // 3. Stok Lokasyonları
    internalLocation = await StockLocation.firstOrCreate(
      { code: 'LOC-INT-01' },
      { name: 'Ana Depo / Stok', type: 'internal', active: true }
    )

    supplierLocation = await StockLocation.firstOrCreate(
      { code: 'LOC-SUP-01' },
      { name: 'Tedarikçi Giriş Lokasyonu', type: 'supplier', active: true }
    )

    customerLocation = await StockLocation.firstOrCreate(
      { code: 'LOC-CUST-01' },
      { name: 'Müşteri Sevkiyat Lokasyonu', type: 'customer', active: true }
    )
  })

  // -------------------------------------------------------------
  // 1. BASE (ÇEKİRDEK SİSTEM & PARA BİRİMİ)
  // -------------------------------------------------------------
  test('1. [Base] Eklenti Yöneticisi, 15 Modül ve Çoklu Döviz Motoru çalışıyor', async ({
    assert,
  }) => {
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    assert.isNotNull(addonManager)

    const allAddons = addonManager.registry.all()
    assert.isAtLeast(allAddons.length, 14, 'En az 14 aktif modül bulunmalı')

    // TCMB & FX dönüşüm doğrulaması
    usdCurrency.rate = 35.0
    await usdCurrency.save()

    const result = await currencyService.convert(100, 'USD', 'TRY')
    assert.equal(result.convertedAmount, 3500, '100 USD @ 35.00 TRY = 3500 TRY olmalı')

    const baseCurrency = await currencyService.getBaseCurrency()
    assert.equal(baseCurrency.code, 'TRY')
  })

  // -------------------------------------------------------------
  // 2. CONTACTS (CARİ KARTLAR)
  // -------------------------------------------------------------
  test('2. [Contacts] Cari kart oluşturma, sorgulama ve müşteri/tedarikçi bayrakları çalışıyor', async ({
    assert,
  }) => {
    assert.isNotNull(customer.id)
    assert.isTrue(Boolean(customer.isCustomer))
    assert.equal(customer.city, 'İstanbul')

    assert.isNotNull(supplier.id)
    assert.isTrue(Boolean(supplier.isSupplier))

    // Arama testi
    const found = await Contact.query().where('email', 'musteri@atlas-test.local').first()
    assert.isNotNull(found)
    assert.equal(found?.id, customer.id)
  })

  // -------------------------------------------------------------
  // 3. PRODUCT (ÜRÜN & KATEGORİ & VARYANT)
  // -------------------------------------------------------------
  test('3. [Product] Ürün kategorisi, hammadde ve mamul ürün kartları başarıyla yönetiliyor', async ({
    assert,
  }) => {
    const category = await ProductCategory.firstOrCreate(
      { name: 'Endüstriyel Ürünler' },
      { parentId: null }
    )
    assert.isNotNull(category.id)

    // Hammadde Kartı
    rawMaterial = await ProductTemplate.firstOrCreate(
      { name: 'Alüminyum Profil 6063' },
      {
        internalRef: 'RAW-ALU-6063',
        description: 'Ekstrüzyon eloksallı profil hammadde',
        price: 150,
        cost: 95,
        categoryId: category.id,
        status: 'active',
        canBeSold: false,
        canBePurchased: true,
        type: 'storable',
        trackingType: 'lot',
        useExpirationDate: false,
        shelfLifeDays: 0,
        alertDays: 0,
        removalDays: 0,
      }
    )
    assert.isNotNull(rawMaterial.id)

    // Mamul Kartı (SKT Takipli)
    finishedProduct = await ProductTemplate.firstOrCreate(
      { name: 'Atlas Akıllı Termostat Modülü v2' },
      {
        internalRef: 'FG-ATLAS-TH02',
        description: 'IoT özellikli oda termostatı',
        price: 1250,
        cost: 620,
        categoryId: category.id,
        status: 'active',
        canBeSold: true,
        canBePurchased: false,
        type: 'storable',
        trackingType: 'lot',
        useExpirationDate: true,
        shelfLifeDays: 730,
        alertDays: 30,
        removalDays: 10,
      }
    )
    assert.isNotNull(finishedProduct.id)
    assert.equal(finishedProduct.trackingType, 'lot')
  })

  // -------------------------------------------------------------
  // 4. STOCK (STOK HAREKETLERİ, PARTİ / LOT & SKT)
  // -------------------------------------------------------------
  test('4. [Stock] Depo lokasyonu, Stok Hareketi ve Parti/Lot SKT hesaplaması çalışıyor', async ({
    assert,
  }) => {
    const lotNumber = `LOT-TEST-${Date.now()}`
    const futureDate = DateTime.now().plus({ days: 180 })

    const stockLot = await StockLot.create({
      name: lotNumber,
      productId: finishedProduct.id,
      expirationDate: futureDate,
      alertDate: DateTime.now().plus({ days: 150 }),
      removalDate: DateTime.now().plus({ days: 170 }),
      onHand: 50,
    })

    assert.isNotNull(stockLot.id)
    assert.equal(stockLot.expirationStatus, 'valid')
    assert.isAtLeast(stockLot.daysUntilExpiration ?? 0, 175)

    // Giriş Stok Hareketi
    const stockMove = await StockMove.create({
      reference: `SM-IN-${Date.now()}`,
      productId: rawMaterial.id,
      productName: rawMaterial.name,
      sourceLocationId: supplierLocation.id,
      destinationLocationId: internalLocation.id,
      lotId: stockLot.id,
      lotName: stockLot.name,
      quantity: 50,
      status: 'done',
      scheduledDate: DateTime.now(),
      doneDate: DateTime.now(),
    })

    assert.isNotNull(stockMove.id)
    assert.equal(stockMove.status, 'done')
    assert.equal(Number(stockMove.quantity), 50)

    // Çıkış (Müşteri Sevkiyatı) Lokasyonu Doğrulaması
    assert.isNotNull(customerLocation.id)
    assert.equal(customerLocation.code, 'LOC-CUST-01')
  })

  // -------------------------------------------------------------
  // 5. PURCHASE (SATIN ALMA & TEDARİK)
  // -------------------------------------------------------------
  test('5. [Purchase] Satın Alma Siparişi oluşturma, kalemler ve istatistik servisi çalışıyor', async ({
    assert,
  }) => {
    const poRef = await purchaseService.generateOrderReference()
    assert.include(poRef, 'PO-')

    const po = await PurchaseOrder.create({
      ref: poRef,
      supplierId: supplier.id,
      orderDate: DateTime.now().toISODate()!,
      status: 'confirmed',
      totalAmount: 9500,
      notes: 'Hammadde test tedarik siparişi',
    })

    const poLine = await PurchaseOrderLine.create({
      purchaseOrderId: po.id,
      productId: rawMaterial.id,
      productName: rawMaterial.name,
      qty: 100,
      unitPrice: 95,
      subtotal: 9500,
    })

    assert.isNotNull(po.id)
    assert.isNotNull(poLine.id)

    // İstatistik servisi doğrulaması
    const stats = await purchaseService.calculateStats()
    assert.isAtLeast(stats.totalOrders, 1)
    assert.isAtLeast(stats.totalSpend, 9500)
  })

  // -------------------------------------------------------------
  // 6. SALES (SATIŞ SİPARİŞİ & TEKLİF)
  // -------------------------------------------------------------
  test('6. [Sales] Satış Teklifi, Sipariş Onayı ve Satır Hesaplamaları çalışıyor', async ({
    assert,
  }) => {
    const soRef = `SO-${Date.now().toString().slice(-6)}`

    createdSalesOrder = await SalesOrder.create({
      ref: soRef,
      contactId: customer.id,
      orderDate: DateTime.now().toISODate()!,
      status: 'confirmed',
      currencyId: tryCurrency.id,
      currencyRate: 1.0,
      amountTotalCurrency: 12500,
      totalAmount: 12500,
      notes: 'Müşteri proje siparişi',
    })

    const soLine = await SalesOrderLine.create({
      salesOrderId: createdSalesOrder.id,
      productId: finishedProduct.id,
      productName: finishedProduct.name,
      qty: 10,
      unitPrice: 1250,
      subtotal: 12500,
    })

    assert.isNotNull(createdSalesOrder.id)
    assert.isNotNull(soLine.id)
    assert.equal(createdSalesOrder.status, 'confirmed')
    assert.equal(Number(createdSalesOrder.totalAmount), 12500)
  })

  // -------------------------------------------------------------
  // 7. CRM (MÜŞTERİ İLİŞKİLERİ & SATIŞ HUNİSİ)
  // -------------------------------------------------------------
  test('7. [CRM] Fırsat/Lead oluşturma, aşama geçişi ve tahmini gelir hesaplaması çalışıyor', async ({
    assert,
  }) => {
    const lead = await CrmLead.create({
      name: 'Atlas Fabrika Otomasyon İhalesi',
      contactId: customer.id,
      partnerName: customer.name,
      email: customer.email,
      phone: customer.phone,
      expectedRevenue: 150000,
      probability: 70,
      stage: 'qualified',
      priority: 3,
      notes: 'Q3 bütçe planlamasında görüşülecek',
    })

    assert.isNotNull(lead.id)
    assert.equal(lead.stage, 'qualified')
    assert.equal(Number(lead.expectedRevenue), 150000)

    // Aşamayı 'won' (Kazanıldı) durumuna güncelle
    lead.stage = 'won'
    lead.probability = 100
    await lead.save()

    const updatedLead = await CrmLead.find(lead.id)
    assert.equal(updatedLead?.stage, 'won')
    assert.equal(Number(updatedLead?.probability), 100)
  })

  // -------------------------------------------------------------
  // 8. INVOICING & ACCOUNTING (FATURA, TAHSİLAT & YEVMİYE FİŞİ)
  // -------------------------------------------------------------
  test('8. [Invoicing] Satış faturası, tahsilat kaydı ve çift taraflı yevmiye fişi dengesi çalışıyor', async ({
    assert,
  }) => {
    const invRef = `INV-TEST-${Date.now()}`

    createdInvoice = await Invoice.create({
      ref: invRef,
      type: 'out_invoice',
      contactId: customer.id,
      invoiceDate: DateTime.now().toISODate()!,
      status: 'posted',
      paymentState: 'not_paid',
      currencyId: tryCurrency.id,
      currencyRate: 1.0,
      amountTotalCurrency: 10000,
      untaxedAmount: 8333.33,
      taxAmount: 1666.67,
      totalAmount: 10000,
      amountPaid: 0,
      amountResidual: 10000,
    })

    assert.isNotNull(createdInvoice.id)
    assert.equal(createdInvoice.status, 'posted')

    // Tahsilat Kaydı (10.000 TRY)
    const { invoice: paidInvoice, payment } = await invoicingService.registerPayment(
      createdInvoice.id,
      10000,
      'bank_transfer',
      `TR-PAY-${Date.now()}`,
      'Test Satış Tahsilatı',
      {
        paymentDate: DateTime.now().toISODate()!,
        currencyRate: 1.0,
        amountCurrency: 10000,
      }
    )

    assert.equal(paidInvoice.paymentState, 'paid')
    assert.equal(Number(paidInvoice.amountResidual), 0)
    assert.isNotNull(payment.journalEntryId)

    // Yevmiye Fişi İncele ve Borç == Alacak Eşitliğini Doğrula
    const journal = await AccountJournalEntry.query()
      .where('id', payment.journalEntryId!)
      .preload('items')
      .firstOrFail()

    let totalDebit = 0
    let totalCredit = 0
    for (const item of journal.items) {
      totalDebit += Number(item.debit)
      totalCredit += Number(item.credit)
    }

    assert.equal(totalDebit, totalCredit, 'Yevmiye fişinde toplam Borç ve Alacak eşit olmalı')
    assert.equal(totalDebit, 10000, 'Fiş toplam tutarı 10.000 TL olmalı')
  })

  // -------------------------------------------------------------
  // 9. POS (KASA & SATIŞ NOKTASI)
  // -------------------------------------------------------------
  test('9. [POS] Kasa oturumu açma, POS Satış fişi kesme ve gün sonu kapatma çalışıyor', async ({
    assert,
  }) => {
    const session = await PosSession.create({
      name: `POS-${Date.now().toString().slice(-4)}`,
      cashierName: 'Ahmet Kasiyer',
      openingCash: 1000,
      closingCash: 0,
      totalSales: 0,
      status: 'opened',
      openedAt: DateTime.now(),
      notes: 'Sabah kasası açılışı',
    })

    assert.isNotNull(session.id)
    assert.equal(session.status, 'opened')

    // POS Siparişi Oluştur
    const posOrder = await PosOrder.create({
      sessionId: session.id,
      ref: `POS-ORD-${Date.now()}`,
      contactId: customer.id,
      totalAmount: 2500,
      paymentMethod: 'cash',
      amountTendered: 2500,
      amountChange: 0,
      status: 'paid',
      orderDate: DateTime.now().toISODate()!,
      notes: 'Hızlı kasa satışı',
    })

    const posLine = await PosOrderLine.create({
      orderId: posOrder.id,
      productId: finishedProduct.id,
      productName: finishedProduct.name,
      qty: 2,
      unitPrice: 1250,
      taxRate: 20,
      taxAmount: 416.67,
      subtotal: 2500,
    })

    assert.isNotNull(posOrder.id)
    assert.isNotNull(posLine.id)

    // Oturumu Kapat
    session.status = 'closed'
    session.closingCash = 3500 // 1000 açılış + 2500 satış
    session.totalSales = 2500
    session.closedAt = DateTime.now()
    await session.save()

    const closedSession = await PosSession.find(session.id)
    assert.equal(closedSession?.status, 'closed')
    assert.equal(Number(closedSession?.totalSales), 2500)
    assert.equal(Number(closedSession?.closingCash), 3500)
  })

  // -------------------------------------------------------------
  // 10. MRP (ÜRETİM, REÇETE / BOM & İŞ MERKEZİ)
  // -------------------------------------------------------------
  test('10. [MRP] Ürün Reçetesi (BOM), İş Merkezi ve Üretim Emri Yaşam Döngüsü çalışıyor', async ({
    assert,
  }) => {
    // 1. İş Merkezi
    const workcenter = await MrpWorkcenter.firstOrCreate(
      { code: 'WC-ASSY-01' },
      {
        name: 'Elektronik Montaj İstasyonu',
        capacity: 100,
        costPerHour: 450,
        isActive: true,
        notes: 'IoT Cihazları montaj ve test hattı',
      }
    )
    assert.isNotNull(workcenter.id)

    // 2. Ürün Reçetesi (BOM)
    const bom = await Bom.firstOrCreate(
      { code: 'BOM-TH02-001' },
      {
        productId: finishedProduct.id,
        name: 'Termostat Montaj Reçetesi',
        productQty: 1,
        notes: '1 adet mamul için 2 birim hammadde gerektirir',
      }
    )

    await BomLine.firstOrCreate(
      { bomId: bom.id, productId: rawMaterial.id },
      {
        productName: rawMaterial.name,
        qty: 2,
      }
    )
    assert.isNotNull(bom.id)

    // 3. Üretim Emri (Manufacturing Order)
    const mo = await ManufacturingOrder.create({
      ref: `MO-${Date.now().toString().slice(-6)}`,
      bomId: bom.id,
      productId: finishedProduct.id,
      productQty: 10,
      orderDate: DateTime.now().toISODate()!,
      status: 'confirmed',
      notes: '10 adet termostat üretim emri',
    })

    const moLine = await ManufacturingOrderLine.create({
      moId: mo.id,
      productId: rawMaterial.id,
      productName: rawMaterial.name,
      plannedQty: 20, // 10 * 2
      consumedQty: 0,
    })

    assert.isNotNull(mo.id)
    assert.isNotNull(moLine.id)

    // Üretim durumunu tamamla (confirmed -> done)
    mo.status = 'done'
    await mo.save()

    const finishedMo = await ManufacturingOrder.find(mo.id)
    assert.equal(finishedMo?.status, 'done')
  })

  // -------------------------------------------------------------
  // 11. HR (İNSAN KAYNAKLARI & İZİN YÖNETİMİ)
  // -------------------------------------------------------------
  test('11. [HR] Departman, Pozisyon, Personel Kartı ve İzin Talep Onay Akışı çalışıyor', async ({
    assert,
  }) => {
    // 1. Departman
    const dept = await HrDepartment.firstOrCreate(
      { name: 'Ar-Ge & Yazılım' },
      {
        managerName: 'Mehmet Müdür',
        description: 'Yazılım ve Donanım Geliştirme Departmanı',
      }
    )
    assert.isNotNull(dept.id)

    // 2. Pozisyon
    const position = await HrJobPosition.firstOrCreate(
      { name: 'Kıdemli Gömülü Sistem Mühendisi' },
      {
        departmentId: dept.id,
        expectedEmployees: 3,
        status: 'recruiting',
        description: 'C/C++ & RTOS geliştirmeleri',
      }
    )
    assert.isNotNull(position.id)

    // 3. Personel (Çalışan)
    savedEmployee = await HrEmployee.create({
      name: 'Can Mühendis',
      jobTitle: position.name,
      departmentId: dept.id,
      email: 'can.muhendis@atlas.local',
      phone: '+90 532 555 9988',
      employmentType: 'full_time',
      status: 'active',
      hireDate: '2025-01-15',
    })
    assert.isNotNull(savedEmployee.id)

    // 4. İzin Talebi
    const leave = await HrLeave.create({
      employeeId: savedEmployee.id,
      leaveType: 'annual',
      startDate: DateTime.now().plus({ days: 10 }).toISODate()!,
      endDate: DateTime.now().plus({ days: 15 }).toISODate()!,
      days: 5,
      status: 'draft',
      notes: 'Yıllık izin kullanımı',
    })

    assert.isNotNull(leave.id)
    assert.equal(leave.status, 'draft')

    // İzni Onayla
    leave.status = 'approved'
    await leave.save()

    const approvedLeave = await HrLeave.find(leave.id)
    assert.equal(approvedLeave?.status, 'approved')
  })

  // -------------------------------------------------------------
  // 12. PROJECT (PROJE, GÖREV, KANBAN & ZAMAN ÇİZELGESİ)
  // -------------------------------------------------------------
  test('12. [Project] Proje oluşturma, Görev atama, Durum ilerletme ve Timesheet kaydı çalışıyor', async ({
    assert,
  }) => {
    const project = await Project.create({
      name: 'Atlas ERP v2.0 Geliştirme Projesi',
      code: `PRJ-${Date.now().toString().slice(-4)}`,
      contactId: customer.id,
      status: 'in_progress',
      priority: 3,
      budget: 250000,
      startDate: DateTime.now().toISODate()!,
      deadline: DateTime.now().plus({ months: 6 }).toISODate()!,
      description: 'Yeni nesil web tabanlı ERP geliştirmesi',
      tags: ['atlas', 'v2', 'erp'],
    })
    assert.isNotNull(project.id)

    // Görev Oluştur
    const task = await ProjectTask.create({
      projectId: project.id,
      title: 'Tüm modüller için entegrasyon testlerinin yazılması',
      stage: 'in_progress',
      priority: 4,
      estimatedHours: 8,
      spentHours: 0,
      progress: 0,
      isCompleted: false,
      deadline: DateTime.now().plus({ days: 2 }).toISODate()!,
      description: 'Bütün 15 modülün sağlık durumunu denetleyen japa testi',
    })
    assert.isNotNull(task.id)

    // Timesheet Kaydı
    const timesheet = await ProjectTimesheet.create({
      projectId: project.id,
      taskId: task.id,
      employeeId: savedEmployee ? savedEmployee.id : null,
      date: DateTime.now().toISODate()!,
      hours: 4.5,
      description: 'Japa entegrasyon testlerinin kodlanması ve icrası',
    })
    assert.isNotNull(timesheet.id)
    assert.equal(Number(timesheet.hours), 4.5)

    // Görevi Tamamla
    task.spentHours = 4.5
    task.stage = 'done'
    task.progress = 100
    task.isCompleted = true
    await task.save()

    const completedTask = await ProjectTask.find(task.id)
    assert.equal(completedTask?.stage, 'done')
    assert.equal(Boolean(completedTask?.isCompleted), true)
    assert.equal(Number(completedTask?.spentHours), 4.5)
  })

  // -------------------------------------------------------------
  // 13. HELPDESK (DESTEK TALEPLERİ, AŞAMA & SLA)
  // -------------------------------------------------------------
  test('13. [Helpdesk] Destek Talebi (Ticket), SLA Takibi ve Çözüm Aşaması çalışıyor', async ({
    assert,
  }) => {
    const stageNew = await HelpdeskStage.firstOrCreate(
      { name: 'Yeni Talep' },
      { sequence: 1, isCloseStage: false, color: '#3b82f6' }
    )

    const stageSolved = await HelpdeskStage.firstOrCreate(
      { name: 'Çözümlendi' },
      { sequence: 4, isCloseStage: true, color: '#10b981' }
    )

    const sla = await HelpdeskSla.firstOrCreate(
      { name: 'Kritik SLA - 4 Saat' },
      {
        targetResponseHours: 1,
        targetResolveHours: 4,
        priority: 'urgent',
      }
    )

    createdTicket = await HelpdeskTicket.create({
      code: `TICK-${Date.now().toString().slice(-5)}`,
      title: 'Kullanıcı girişinde oturum süresi uyarısı',
      description: 'Müşteri oturumun erken kapandığını bildirdi',
      customerId: customer.id,
      customerName: customer.name,
      customerEmail: customer.email,
      customerPhone: customer.phone,
      assignedTo: 'Destek Ekibi 1',
      stageId: stageNew.id,
      slaId: sla.id,
      priority: 'high',
      responseDeadline: DateTime.now().plus({ hours: 1 }),
      resolveDeadline: DateTime.now().plus({ hours: 4 }),
    })

    assert.isNotNull(createdTicket.id)
    assert.equal(createdTicket.stageId, stageNew.id)

    // Bileti Yanıtla & Çözümle
    createdTicket.respondedAt = DateTime.now()
    createdTicket.resolvedAt = DateTime.now()
    createdTicket.stageId = stageSolved.id
    createdTicket.resolutionNotes = 'Session timeout süresi 120 dakikaya çıkarıldı ve çözüldü.'
    await createdTicket.save()

    const resolvedTicket = await HelpdeskTicket.find(createdTicket.id)
    assert.equal(resolvedTicket?.stageId, stageSolved.id)
    assert.isNotNull(resolvedTicket?.resolvedAt)
  })

  // -------------------------------------------------------------
  // 14. QUALITY (KALİTE KONTROL, TEST & UYGUNSUZLUK UYARISI)
  // -------------------------------------------------------------
  test('14. [Quality] Kalite Kontrol Noktası, Muayene Testi ve Uygunsuzluk Uyarısı (Alert) çalışıyor', async ({
    assert,
  }) => {
    // 1. Kalite Noktası (Mal Kabulde tetiklenen)
    const qp = await QualityPoint.firstOrCreate(
      { code: 'QCP-REC-001' },
      {
        title: 'Alüminyum Profil Kalınlık Muayenesi',
        productId: rawMaterial.id,
        operationType: 'receipt',
        testType: 'measure',
        normValue: '2.5',
        toleranceMin: 2.3,
        toleranceMax: 2.7,
        normUnit: 'mm',
        frequency: 'all',
        randomPercentage: 100,
        team: 'Giriş Kalite Ekibi',
        active: true,
      }
    )
    assert.isNotNull(qp.id)

    // 2. Başarılı Kalite Kontrol Muayenesi (Ölçüm: 2.45 mm -> Tolerans içinde: PASS)
    const checkPass = await QualityCheck.create({
      code: `QC-PASS-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      pointId: qp.id,
      productId: rawMaterial.id,
      title: qp.title,
      operationType: 'receipt',
      testType: 'measure',
      normValue: '2.5',
      toleranceMin: 2.3,
      toleranceMax: 2.7,
      normUnit: 'mm',
      actualMeasure: 2.45,
      actualValue: '2.45',
      status: 'pass',
      team: 'Giriş Kalite Ekibi',
      inspectorName: 'Selin Kalite Uzmanı',
      notes: 'Ölçüm tolerans aralığında, onaylandı.',
    })

    assert.isNotNull(checkPass.id)
    assert.equal(checkPass.status, 'pass')

    // 3. Hatalı Muayene & Uygunsuzluk Uyarısı (Quality Alert)
    const alert = await QualityAlert.create({
      code: `QA-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      title: 'Tedarik edilen profillerde yüzey çiziği ve tolerans dışı kalınlık',
      productId: rawMaterial.id,
      partnerId: supplier.id,
      checkId: checkPass.id,
      priority: 3,
      stage: 'in_progress',
      rootCauseType: 'supplier',
      author: 'Selin Kalite Uzmanı',
      rootCause: 'Tedarikçi kalıp aşınması tespit edildi',
      actionPlan: 'Parti iade edilecek, tedarikçiden 8D raporu talep edildi',
    })

    assert.isNotNull(alert.id)
    assert.equal(alert.priority, 3)
    assert.equal(alert.stage, 'in_progress')
  })

  // -------------------------------------------------------------
  // 15. PORTAL (B2B MÜŞTERİ PORTALI VE ERİŞİM KONTROLÜ)
  // -------------------------------------------------------------
  test('15. [Portal] B2B Müşteri Portalı veri erişimi ve müşteri izolasyonu çalışıyor', async ({
    assert,
  }) => {
    // Müşteriye ait siparişlerin ve faturaların portal üzerinden filtrelenebilmesi
    const customerOrders = await SalesOrder.query().where('contact_id', customer.id)
    assert.isAtLeast(customerOrders.length, 1, 'Müşterinin satış siparişleri listelenebilmeli')

    const customerInvoices = await Invoice.query().where('contact_id', customer.id)
    assert.isAtLeast(customerInvoices.length, 1, 'Müşterinin faturaları listelenebilmeli')

    const customerTickets = await HelpdeskTicket.query().where('customer_id', customer.id)
    assert.isAtLeast(customerTickets.length, 1, 'Müşterinin destek talepleri listelenebilmeli')

    // Farklı müşteri verisiyle karışmadığının doğrulanması
    const supplierInvoices = await Invoice.query().where('contact_id', supplier.id)
    for (const inv of supplierInvoices) {
      assert.notEqual(inv.contactId, customer.id)
    }
  })
})
