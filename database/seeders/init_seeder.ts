import crypto from 'node:crypto'
import { BaseSeeder } from '@adonisjs/lucid/seeders'
import { DateTime } from 'luxon'
import Tenant from '../../addons/base/models/tenant.ts'
import User from '../../addons/base/models/user.ts'
import Role from '../../addons/base/models/role.ts'
import Permission from '../../addons/base/models/permission.ts'
import UserRole from '../../addons/base/models/user_role.ts'
import Contact from '../../addons/contacts/models/contact.ts'
import ProductCategory from '../../addons/product/models/product_category.ts'
import ProductTemplate from '../../addons/product/models/product_template.ts'
import StockLocation from '../../addons/stock/models/stock_location.ts'
import StockMove from '../../addons/stock/models/stock_move.ts'
import SalesOrder from '../../addons/sales/models/sales_order.ts'
import SalesOrderLine from '../../addons/sales/models/sales_order_line.ts'
import PurchaseOrder from '../../addons/purchase/models/purchase_order.ts'
import PurchaseOrderLine from '../../addons/purchase/models/purchase_order_line.ts'
import Invoice from '../../addons/invoicing/models/invoice.ts'
import InvoiceLine from '../../addons/invoicing/models/invoice_line.ts'
import InvoicePayment from '../../addons/invoicing/models/invoice_payment.ts'
import Bom from '../../addons/mrp/models/bom.ts'
import BomLine from '../../addons/mrp/models/bom_line.ts'
import ManufacturingOrder from '../../addons/mrp/models/manufacturing_order.ts'
import ManufacturingOrderLine from '../../addons/mrp/models/manufacturing_order_line.ts'
import CrmLead from '../../addons/crm/models/crm_lead.ts'
import CrmStage from '../../addons/crm/models/crm_stage.ts'
import CrmLostReason from '../../addons/crm/models/crm_lost_reason.ts'
import CrmActivity from '../../addons/crm/models/crm_activity.ts'
import HrDepartment from '../../addons/hr/models/hr_department.ts'
import HrEmployee from '../../addons/hr/models/hr_employee.ts'
import HrLeave from '../../addons/hr/models/hr_leave.ts'
import HrExpense from '../../addons/hr/models/hr_expense.ts'
import HrLeaveAllocation from '../../addons/hr/models/hr_leave_allocation.ts'
import HrJobPosition from '../../addons/hr/models/hr_job_position.ts'
import HrApplicant from '../../addons/hr/models/hr_applicant.ts'
import HrPayslip from '../../addons/hr/models/hr_payslip.ts'
import HrPublicHoliday from '../../addons/hr/models/hr_public_holiday.ts'
import payrollService from '../../addons/hr/services/payroll_service.ts'
import StockTransfer from '../../addons/stock/models/stock_transfer.ts'
import PosSession from '../../addons/pos/models/pos_session.ts'
import PosOrder from '../../addons/pos/models/pos_order.ts'
import PosOrderLine from '../../addons/pos/models/pos_order_line.ts'
import Project from '../../addons/project/models/project.ts'
import ProjectTask from '../../addons/project/models/project_task.ts'
import ProjectTimesheet from '../../addons/project/models/project_timesheet.ts'
import ProductPricelist from '../../addons/product/models/product_pricelist.ts'
import PricelistItem from '../../addons/product/models/pricelist_item.ts'
import StockLot from '../../addons/stock/models/stock_lot.ts'
import PaymentTerm from '../../addons/invoicing/models/payment_term.ts'
import PaymentTermLine from '../../addons/invoicing/models/payment_term_line.ts'
import HelpdeskStage from '../../addons/helpdesk/models/helpdesk_stage.ts'
import HelpdeskSla from '../../addons/helpdesk/models/helpdesk_sla.ts'
import HelpdeskTicket from '../../addons/helpdesk/models/helpdesk_ticket.ts'
import ProductAttribute from '../../addons/product/models/product_attribute.ts'
import ProductAttributeValue from '../../addons/product/models/product_attribute_value.ts'
import StockOrderpoint from '../../addons/stock/models/stock_orderpoint.ts'
import MrpWorkcenter from '../../addons/mrp/models/mrp_workcenter.ts'
import BomOperation from '../../addons/mrp/models/bom_operation.ts'
import MaintenanceRequest from '../../addons/mrp/models/maintenance_request.ts'
import QualityCheck from '../../addons/quality/models/quality_check.ts'
import AccountAccount from '../../addons/invoicing/models/account_account.ts'
import AccountJournalEntry from '../../addons/invoicing/models/account_journal_entry.ts'
import AccountJournalItem from '../../addons/invoicing/models/account_journal_item.ts'

export default class extends BaseSeeder {
  async run() {
    const today = new Date().toISOString().split('T')[0]
    const now = DateTime.now()

    // 0a. Default Enterprise Tenant (unlocks all 16 modules on fresh DB / local setup)
    await Tenant.firstOrCreate(
      { slug: 'default' },
      {
        uuid: crypto.randomUUID(),
        name: 'Atlas ERP (Varsayılan)',
        slug: 'default',
        plan: 'enterprise',
        status: 'active',
        maxUsers: 100,
        maxCompanies: 10,
      }
    )

    // 0b. Default SuperAdmin & Role-Based Demo Users (idempotent)
    await User.firstOrCreate(
      { email: 'admin@atlas.dev' },
      {
        fullName: 'Admin User',
        email: 'admin@atlas.dev',
        password: 'password123',
        isSuperuser: true,
        status: 'active',
      }
    )

    const demoPersonas = [
      {
        fullName: 'Zeynep Kaya (Satış & CRM)',
        email: 'sales@atlas.dev',
        roleCode: 'sales_specialist',
        roleName: 'Satış & CRM Uzmanı',
        addon: 'sales',
        permissions: [
          'sales.order.read',
          'sales.order.view',
          'sales.order.create',
          'sales.order.confirm',
          'sales.order.cancel',
          'contacts.view',
          'contacts.create',
          'contacts.edit',
          'product.view',
          'crm.lead.view',
          'crm.lead.create',
          'crm.lead.convert',
        ],
      },
      {
        fullName: 'Kemal Arslan (Muhasebe & Finans)',
        email: 'finance@atlas.dev',
        roleCode: 'finance_specialist',
        roleName: 'Muhasebe & Finans Uzmanı',
        addon: 'invoicing',
        permissions: [
          'invoicing.invoice.view',
          'invoicing.invoice.create',
          'invoicing.invoice.post',
          'invoicing.payment.register',
          'invoicing.accounting.journals',
          'contacts.view',
          'sales.order.view',
          'purchase.order.view',
        ],
      },
      {
        fullName: 'Murat Demir (Depo & Üretim)',
        email: 'warehouse@atlas.dev',
        roleCode: 'warehouse_manager',
        roleName: 'Depo & Üretim Sorumlusu',
        addon: 'stock',
        permissions: [
          'stock.inventory.view',
          'stock.move.create',
          'stock.location.manage',
          'product.view',
          'product.price.edit',
          'purchase.order.view',
          'purchase.order.create',
          'purchase.order.confirm',
          'mrp.bom.manage',
          'mrp.order.create',
          'mrp.order.produce',
          'quality.overview.view',
          'quality.point.manage',
          'quality.check.view',
          'quality.check.validate',
          'quality.alert.manage',
          'quality.team.manage',
        ],
      },
      {
        fullName: 'Elif Şahin (İnsan Kaynakları)',
        email: 'hr@atlas.dev',
        roleCode: 'hr_specialist',
        roleName: 'İK Uzmanı',
        addon: 'hr',
        permissions: [
          'hr.employee.view',
          'hr.employee.manage',
          'hr.leave.approve',
          'hr.payroll.compute',
          'hr.payroll.manage',
        ],
      },
      {
        fullName: 'Can Öztürk (Standart Kullanıcı)',
        email: 'user@atlas.dev',
        roleCode: 'standard_viewer',
        roleName: 'Standart İzleyici',
        addon: 'base',
        permissions: ['contacts.view', 'product.view'],
      },
    ]

    for (const persona of demoPersonas) {
      const user = await User.firstOrCreate(
        { email: persona.email },
        {
          fullName: persona.fullName,
          email: persona.email,
          password: 'password123',
          isSuperuser: false,
          status: 'active',
        }
      )

      const role = await Role.firstOrCreate(
        { code: persona.roleCode },
        {
          name: persona.roleName,
          code: persona.roleCode,
          addon: persona.addon,
          description: `${persona.roleName} test rolü`,
          isSystem: false,
        }
      )

      const permissionIds: number[] = []
      for (const permCode of persona.permissions) {
        const [addonName, resourceName] = permCode.split('.')
        const perm = await Permission.firstOrCreate(
          { code: permCode },
          {
            name: permCode,
            code: permCode,
            addon: addonName || persona.addon,
            category: resourceName || 'general',
            description: permCode,
          }
        )
        permissionIds.push(perm.id)
      }

      await role.related('permissions').sync(permissionIds, true)

      await UserRole.firstOrCreate(
        { userId: user.id, roleId: role.id, companyId: null },
        { userId: user.id, roleId: role.id, companyId: null }
      )
    }

    // 1. Stock Locations
    const locMain = await StockLocation.firstOrCreate(
      { id: 1 },
      { id: 1, name: 'Ana Depo (Merkez)', code: 'WH-MAIN', type: 'internal' }
    )
    await StockLocation.firstOrCreate(
      { id: 2 },
      { id: 2, name: 'Müşteri Lokasyonu', code: 'CUSTOMER-OUT', type: 'customer' }
    )
    const locSupplier = await StockLocation.firstOrCreate(
      { id: 3 },
      { id: 3, name: 'Tedarikçi Giriş', code: 'SUPPLIER-IN', type: 'supplier' }
    )

    // 2. Contacts (Customers & Partners)
    let mehmet = await Contact.findBy('name', 'Mehmet Yılmaz')
    if (!mehmet) {
      mehmet = await Contact.create({
        name: 'Mehmet Yılmaz',
        company: 'Atlas Teknoloji A.Ş.',
        type: 'company',
        email: 'mehmet@atlas.dev',
        phone: '+90 532 111 2233',
        city: 'İstanbul',
        address: 'Büyükdere Cad. No:192 Levent',
        website: 'https://atlas.dev',
        taxId: '1234567890',
        tags: 'Müşteri, VIP',
        notes: 'Atlas ana iş ortağı ve stratejik müşteri.',
        isCustomer: true,
        isSupplier: false,
      })
    }

    let ayse = await Contact.findBy('name', 'Ayşe Demir')
    if (!ayse) {
      ayse = await Contact.create({
        name: 'Ayşe Demir',
        company: 'Demir Elektronik & Donanım San.',
        type: 'company',
        email: 'ayse@demirelektronik.com',
        phone: '+90 535 222 3344',
        city: 'Ankara',
        address: 'Eskişehir Yolu 12. Km Çankaya',
        taxId: '9876543210',
        tags: 'Tedarikçi',
        notes: 'Elektronik bileşen ve hammadde tedarikçisi.',
        isCustomer: false,
        isSupplier: true,
      })
    }

    let can = await Contact.findBy('name', 'Can Özkan')
    if (!can) {
      can = await Contact.create({
        name: 'Can Özkan',
        company: 'Özkan Otomasyon Ltd.',
        type: 'company',
        email: 'can.ozkan@ozkanoto.com',
        phone: '+90 541 333 4455',
        city: 'İzmir',
        address: 'Alsancak Mah. 1442 Sokak No:5',
        taxId: '5432167890',
        tags: 'Müşteri',
        isCustomer: true,
        isSupplier: false,
      })
    }

    // 3. Product Categories
    let cat1 = await ProductCategory.findBy('name', 'Endüstriyel Elektronik')
    if (!cat1) cat1 = await ProductCategory.create({ name: 'Endüstriyel Elektronik', sequence: 10 })

    let cat2 = await ProductCategory.findBy('name', 'Sensör & Otomasyon')
    if (!cat2) cat2 = await ProductCategory.create({ name: 'Sensör & Otomasyon', sequence: 20 })

    let cat3 = await ProductCategory.findBy('name', 'Yazılım & Lisans')
    if (!cat3) cat3 = await ProductCategory.create({ name: 'Yazılım & Lisans', sequence: 30 })

    let cat4 = await ProductCategory.findBy('name', 'Hammadde & Bileşenler')
    if (!cat4) cat4 = await ProductCategory.create({ name: 'Hammadde & Bileşenler', sequence: 40 })

    // 4. Products (Finished Goods, Services, Raw Materials)
    let p1 = await ProductTemplate.findBy('internalRef', 'PLC-MOD-2026')
    if (!p1) {
      p1 = await ProductTemplate.create({
        name: 'Endüstriyel PLC Kontrol Kartı v2',
        internalRef: 'PLC-MOD-2026',
        categoryId: cat1.id,
        price: 24500,
        cost: 12000,
        barcode: '869012345601',
        description: '32 Giriş / 16 Çıkış Modbus TCP destekli kontrol ünitesi.',
        status: 'active',
        canBeSold: true,
        canBePurchased: false,
        type: 'storable',
      })
    }

    let p2 = await ProductTemplate.findBy('internalRef', 'SNS-OPT-050')
    if (!p2) {
      p2 = await ProductTemplate.create({
        name: 'Optik Lazer Mesafe Sensörü 50m',
        internalRef: 'SNS-OPT-050',
        categoryId: cat2.id,
        price: 8900,
        cost: 5200,
        barcode: '869012345602',
        description: 'IP67 korumalı milimetrik hassasiyetli mesafe sensörü.',
        status: 'active',
        canBeSold: true,
        canBePurchased: true,
        type: 'storable',
      })
    }

    let p3 = await ProductTemplate.findBy('internalRef', 'SFT-SCD-001')
    if (!p3) {
      p3 = await ProductTemplate.create({
        name: 'Atlas SCADA Sunucu Lisansı',
        internalRef: 'SFT-SCD-001',
        categoryId: cat3.id,
        price: 45000,
        cost: 10000,
        barcode: '869012345603',
        description: 'Sınırsız tag ve 10 eşzamanlı istemci destekli SCADA lisansı.',
        status: 'active',
        canBeSold: true,
        canBePurchased: false,
        type: 'service',
      })
    }

    // Raw Materials for BoM
    let raw1 = await ProductTemplate.findBy('internalRef', 'RAW-PCB-001')
    if (!raw1) {
      raw1 = await ProductTemplate.create({
        name: 'Boş 4 Katmanlı PCB Kartı',
        internalRef: 'RAW-PCB-001',
        categoryId: cat4.id,
        price: 3500,
        cost: 2200,
        description: 'FR4 altın kaplama endüstriyel PCB plaket.',
        status: 'active',
        canBeSold: false,
        canBePurchased: true,
        type: 'storable',
      })
    }

    let raw2 = await ProductTemplate.findBy('internalRef', 'RAW-RLY-24V')
    if (!raw2) {
      raw2 = await ProductTemplate.create({
        name: '24V Endüstriyel Güç Rölesi (10A)',
        internalRef: 'RAW-RLY-24V',
        categoryId: cat4.id,
        price: 850,
        cost: 450,
        description: 'DIN ray uyumlu opto-izole röle modülü.',
        status: 'active',
        canBeSold: false,
        canBePurchased: true,
        type: 'storable',
      })
    }

    let raw3 = await ProductTemplate.findBy('internalRef', 'RAW-KLM-16P')
    if (!raw3) {
      raw3 = await ProductTemplate.create({
        name: 'Vidalı Klemens Bloğu 16 Pin',
        internalRef: 'RAW-KLM-16P',
        categoryId: cat4.id,
        price: 400,
        cost: 200,
        description: 'Yaylı endüstriyel klemens konnektörü.',
        status: 'active',
        canBeSold: false,
        canBePurchased: true,
        type: 'storable',
      })
    }

    // 5. Initial Stock Moves (Depo Girişleri)
    const stockMoveCount = await StockMove.query().count('* as total')
    if (Number(stockMoveCount[0].$extras.total) === 0) {
      await StockMove.createMany([
        {
          reference: 'INIT-PLC-2026',
          productId: p1.id,
          productName: p1.name,
          sourceLocationId: locSupplier.id,
          destinationLocationId: locMain.id,
          quantity: 20,
          status: 'done',
          scheduledDate: now,
          doneDate: now,
        },
        {
          reference: 'INIT-SNS-050',
          productId: p2.id,
          productName: p2.name,
          sourceLocationId: locSupplier.id,
          destinationLocationId: locMain.id,
          quantity: 45,
          status: 'done',
          scheduledDate: now,
          doneDate: now,
        },
        {
          reference: 'INIT-RAW-PCB',
          productId: raw1.id,
          productName: raw1.name,
          sourceLocationId: locSupplier.id,
          destinationLocationId: locMain.id,
          quantity: 50,
          status: 'done',
          scheduledDate: now,
          doneDate: now,
        },
        {
          reference: 'INIT-RAW-RLY',
          productId: raw2.id,
          productName: raw2.name,
          sourceLocationId: locSupplier.id,
          destinationLocationId: locMain.id,
          quantity: 120,
          status: 'done',
          scheduledDate: now,
          doneDate: now,
        },
        {
          reference: 'INIT-RAW-KLM',
          productId: raw3.id,
          productName: raw3.name,
          sourceLocationId: locSupplier.id,
          destinationLocationId: locMain.id,
          quantity: 80,
          status: 'done',
          scheduledDate: now,
          doneDate: now,
        },
      ])
    }

    // 6. BoM (Ürün Ağacı Reçetesi)
    let bom1 = await Bom.findBy('code', 'BOM-001')
    if (!bom1) {
      bom1 = await Bom.create({
        code: 'BOM-001',
        name: 'PLC Kontrol Kartı Montaj Reçetesi',
        productId: p1.id,
        productQty: 1,
        notes: 'Standart fabrika montaj ve test reçetesi.',
      })

      await BomLine.createMany([
        {
          bomId: bom1.id,
          productId: raw1.id,
          productName: raw1.name,
          qty: 1,
        },
        {
          bomId: bom1.id,
          productId: raw2.id,
          productName: raw2.name,
          qty: 4,
        },
        {
          bomId: bom1.id,
          productId: raw3.id,
          productName: raw3.name,
          qty: 2,
        },
      ])
    }

    // 7. Manufacturing Order (İş Emri)
    let mo1 = await ManufacturingOrder.findBy('ref', 'MO-2026-0001')
    if (!mo1) {
      mo1 = await ManufacturingOrder.create({
        ref: 'MO-2026-0001',
        bomId: bom1.id,
        productId: p1.id,
        productQty: 5,
        orderDate: today,
        status: 'confirmed',
        notes: 'Parti #1 Üretim emri (Hazır durumda).',
      })

      await ManufacturingOrderLine.createMany([
        {
          moId: mo1.id,
          productId: raw1.id,
          productName: raw1.name,
          plannedQty: 5,
          consumedQty: 0,
        },
        {
          moId: mo1.id,
          productId: raw2.id,
          productName: raw2.name,
          plannedQty: 20,
          consumedQty: 0,
        },
        {
          moId: mo1.id,
          productId: raw3.id,
          productName: raw3.name,
          plannedQty: 10,
          consumedQty: 0,
        },
      ])
    }

    // 8. Sales Order & Customer Invoice
    let so1 = await SalesOrder.findBy('ref', 'SO-2026-0001')
    if (!so1) {
      so1 = await SalesOrder.create({
        ref: 'SO-2026-0001',
        contactId: mehmet.id,
        orderDate: today,
        status: 'confirmed',
        totalAmount: 57900,
        notes: 'Örnek onaylanmış kurumsal sipariş.',
      })

      await SalesOrderLine.createMany([
        {
          salesOrderId: so1.id,
          productId: p1.id,
          productName: p1.name,
          qty: 2,
          unitPrice: p1.price,
          subtotal: 2 * p1.price,
        },
        {
          salesOrderId: so1.id,
          productId: p2.id,
          productName: p2.name,
          qty: 1,
          unitPrice: p2.price,
          subtotal: p2.price,
        },
      ])

      // Fatura (INV-2026-0001)
      const inv1 = await Invoice.create({
        ref: 'INV-2026-0001',
        type: 'out_invoice',
        contactId: mehmet.id,
        invoiceDate: today,
        dueDate: today,
        status: 'posted',
        paymentState: 'partial',
        sourceDocument: so1.ref,
        untaxedAmount: 57900,
        taxAmount: 11580,
        totalAmount: 69480,
        amountPaid: 20000,
        amountResidual: 49480,
        notes: 'SO-2026-0001 satış siparişinden oluşturulmuştur.',
      })

      await InvoiceLine.createMany([
        {
          invoiceId: inv1.id,
          productId: p1.id,
          productName: p1.name,
          qty: 2,
          unitPrice: p1.price,
          taxRate: 20,
          taxAmount: 2 * p1.price * 0.2,
          subtotal: 2 * p1.price * 1.2,
        },
        {
          invoiceId: inv1.id,
          productId: p2.id,
          productName: p2.name,
          qty: 1,
          unitPrice: p2.price,
          taxRate: 20,
          taxAmount: p2.price * 0.2,
          subtotal: p2.price * 1.2,
        },
      ])

      await InvoicePayment.create({
        invoiceId: inv1.id,
        amount: 20000,
        paymentDate: today,
        paymentMethod: 'bank_transfer',
        reference: 'EFT-8849201',
        notes: 'Ön avans tahsilatı.',
      })
    }

    // 9. Purchase Order & Vendor Bill
    let po1 = await PurchaseOrder.findBy('ref', 'PO-2026-0001')
    if (!po1) {
      po1 = await PurchaseOrder.create({
        ref: 'PO-2026-0001',
        supplierId: ayse.id,
        orderDate: today,
        status: 'confirmed',
        totalAmount: 32000,
        notes: 'Tedarikçi alım siparişi.',
      })

      await PurchaseOrderLine.create({
        purchaseOrderId: po1.id,
        productId: raw1.id,
        productName: raw1.name,
        qty: 10,
        unitPrice: raw1.cost,
        subtotal: 10 * raw1.cost,
      })

      const bill1 = await Invoice.create({
        ref: 'BILL-2026-0001',
        type: 'in_invoice',
        contactId: ayse.id,
        invoiceDate: today,
        dueDate: today,
        status: 'posted',
        paymentState: 'paid',
        sourceDocument: po1.ref,
        untaxedAmount: 22000,
        taxAmount: 4400,
        totalAmount: 26400,
        amountPaid: 26400,
        amountResidual: 0,
        notes: 'PO-2026-0001 satın alma siparişinden oluşturulmuştur.',
      })

      await InvoiceLine.create({
        invoiceId: bill1.id,
        productId: raw1.id,
        productName: raw1.name,
        qty: 10,
        unitPrice: raw1.cost,
        taxRate: 20,
        taxAmount: 4400,
        subtotal: 26400,
      })

      await InvoicePayment.create({
        invoiceId: bill1.id,
        amount: 26400,
        paymentDate: today,
        paymentMethod: 'bank_transfer',
        reference: 'DEK-9928172',
        notes: 'Fatura bedeli ödendi.',
      })
    }

    // 10. CRM v2 Leads, Stages & Activities (Pipeline + Gantt Timeline)
    const crmCount = await CrmLead.query().count('* as total')
    if (Number(crmCount[0].$extras.total) === 0) {
      const stages = await CrmStage.query().orderBy('sequence', 'asc')
      const stageIdBySlug = new Map<string, number>()
      for (const s of stages) stageIdBySlug.set(s.slug, s.id)
      const priceLost = await CrmLostReason.findBy('code', 'price')
      const relDate = (days: number) => DateTime.now().plus({ days }).toISODate()!
      const yr = new Date().getFullYear()

      const createdLeads = await CrmLead.createMany([
        {
          code: `OPP-${yr}-0001`,
          name: '50 Adet SCADA Lisansı & PLC Paketi',
          contactId: mehmet.id,
          partnerName: mehmet.name,
          expectedRevenue: 1225000,
          probability: 75,
          stage: 'proposition',
          stageId: stageIdBySlug.get('proposition') || null,
          startDate: relDate(-12),
          closingDate: relDate(14),
          priority: 3,
          source: 'referral',
          assignedTo: 'Elif Kaya',
          notes: 'Teklif dosyası sunuldu, yönetim kurulu onayı bekleniyor.',
        },
        {
          code: `OPP-${yr}-0002`,
          name: 'Otomotiv Fabrikası Konum Sensörleri',
          partnerName: 'Oyak Renault Otomobil Fabrikaları',
          email: 'tedarik@renault.com.tr',
          phone: '+90 224 230 0000',
          expectedRevenue: 445000,
          probability: 45,
          stage: 'qualified',
          stageId: stageIdBySlug.get('qualified') || null,
          startDate: relDate(-6),
          closingDate: relDate(24),
          priority: 2,
          source: 'partner',
          assignedTo: 'Zeynep Şahin',
          notes: 'Teknik şartname incelendi, demo cihaz gönderilecek.',
        },
        {
          code: `OPP-${yr}-0003`,
          name: 'Teknopark İklimlendirme Otomasyonu',
          contactId: can.id,
          partnerName: can.name,
          expectedRevenue: 180000,
          probability: 100,
          stage: 'won',
          stageId: stageIdBySlug.get('won') || null,
          startDate: relDate(-22),
          closingDate: today,
          priority: 2,
          source: 'direct',
          assignedTo: 'Elif Kaya',
          wonAt: DateTime.now(),
          notes: 'Fırsat kazanıldı, sözleşme imzalandı.',
        },
        {
          code: `OPP-${yr}-0004`,
          name: 'Yeni Tesis Hat Genişletme Talebi',
          partnerName: 'Tofaş Türk Otomobil Fabrikası',
          email: 'info@tofas.com.tr',
          phone: '+90 224 261 0350',
          expectedRevenue: 650000,
          probability: 20,
          stage: 'new',
          stageId: stageIdBySlug.get('new') || null,
          startDate: relDate(-2),
          closingDate: relDate(35),
          priority: 1,
          source: 'website',
          assignedTo: 'Zeynep Şahin',
          notes: 'Web sitesi üzerinden gelen kurumsal talep formu.',
        },
        {
          code: `OPP-${yr}-0005`,
          name: 'Enerji İzleme & Akıllı Pano Modernizasyonu',
          partnerName: 'Arçelik Elektronik A.Ş.',
          email: 'otomasyon@arcelik.com',
          phone: '+90 216 585 8888',
          expectedRevenue: 310000,
          probability: 70,
          stage: 'proposition',
          stageId: stageIdBySlug.get('proposition') || null,
          startDate: relDate(-18),
          closingDate: relDate(-3),
          priority: 3,
          source: 'event',
          assignedTo: 'Elif Kaya',
          notes: 'Fiyat revizyonu görüşülüyor; kapanış tarihi yaklaştı.',
        },
        {
          code: `OPP-${yr}-0006`,
          name: 'Depo Barkod Terminali Yenileme',
          partnerName: 'Ege Lojistik A.Ş.',
          email: 'it@egelojistik.com.tr',
          expectedRevenue: 95000,
          probability: 0,
          stage: 'lost',
          stageId: stageIdBySlug.get('lost') || null,
          lostReasonId: priceLost?.id || null,
          lostReason: 'price',
          lostNote: 'Müşteri bütçesi bu çeyrekte onaylanmadı.',
          startDate: relDate(-25),
          closingDate: relDate(-5),
          priority: 1,
          source: 'cold_call',
          assignedTo: 'Zeynep Şahin',
          lostAt: DateTime.now().minus({ days: 5 }),
          notes: 'Gelecek yıl Q2 bütçesi için tekrar aranacak.',
        },
        // Pre-Qualification Raw Leads (Odoo CRM Leads Inbox)
        {
          recordType: 'lead',
          code: `LEAD-${yr}-0101`,
          name: 'Üretim Hattı IoT Sensör Ağı Talebi',
          partnerName: 'Vestel Elektronik A.Ş.',
          email: 'otomasyon@vestel.com.tr',
          phone: '+90 236 233 0131',
          expectedRevenue: 520000,
          probability: 20,
          stage: 'new',
          stageId: stageIdBySlug.get('new') || null,
          leadScore: 86,
          source: 'website',
          startDate: today,
          notes: 'Web sitesinden teknik katalog ve demo talebi geldi.',
        },
        {
          recordType: 'lead',
          code: `LEAD-${yr}-0102`,
          name: 'Lojistik Merkezi RF El Terminali Tedariki',
          partnerName: 'Borusan Lojistik',
          email: 'satin.alma@borusanlojistik.com',
          phone: '+90 212 414 2000',
          expectedRevenue: 240000,
          probability: 20,
          stage: 'new',
          stageId: stageIdBySlug.get('new') || null,
          leadScore: 74,
          source: 'event',
          startDate: today,
          notes: 'Win Eurasia fuarında kartvizit bırakıldı.',
        },
        {
          recordType: 'lead',
          code: `LEAD-${yr}-0103`,
          name: 'Bakım Planlama Modülü Bilgi Talebi',
          partnerName: 'Kordsa Teknik Tekstil',
          email: 'bilgi@kordsa.com',
          expectedRevenue: 115000,
          probability: 20,
          stage: 'new',
          stageId: stageIdBySlug.get('new') || null,
          leadScore: 58,
          source: 'linkedin',
          startDate: today,
          notes: 'LinkedIn kampanyasından gelen ön bilgi talebi.',
        },
      ])

      if (createdLeads[0]) {
        await CrmActivity.createMany([
          {
            leadId: createdLeads[0].id,
            type: 'meeting',
            title: 'Yönetim kurulu final sunumu',
            dueDate: relDate(3),
            isCompleted: false,
            createdByName: 'Elif Kaya',
          },
          {
            leadId: createdLeads[1].id,
            type: 'call',
            title: 'Demo cihaz teslimat teyidi',
            dueDate: relDate(2),
            isCompleted: false,
            createdByName: 'Zeynep Şahin',
          },
        ])
      }
    }

    // 11. HR Departments & Employees
    const hrDeptCount = await HrDepartment.query().count('* as total')
    if (Number(hrDeptCount[0].$extras.total) === 0) {
      const d1 = await HrDepartment.create({
        name: 'Üretim & Donanım',
        managerName: 'Ahmet Yılmaz',
        description: 'Fabrika montaj ve imalat operasyonları',
      })
      const d2 = await HrDepartment.create({
        name: 'Satış & İş Geliştirme',
        managerName: 'Elif Kaya',
        description: 'Müşteri ilişkileri ve kurumsal satış',
      })
      const d3 = await HrDepartment.create({
        name: 'Yazılım & Ar-Ge',
        managerName: 'Burak Demir',
        description: 'Atlas ERP ve SCADA ürün geliştirme',
      })
      const d4 = await HrDepartment.create({
        name: 'Finans & Muhasebe',
        managerName: 'Zeynep Şahin',
        description: 'Mali tablolar ve bütçe yönetimi',
      })

      const emp1 = await HrEmployee.create({
        name: 'Ahmet Yılmaz',
        jobTitle: 'Kıdemli Otomasyon Mühendisi',
        departmentId: d1.id,
        email: 'ahmet.yilmaz@atlas.dev',
        phone: '+90 532 123 4567',
        workLocation: 'Fabrika - Gebze',
        employmentType: 'full_time',
        status: 'on_leave',
        hireDate: '2023-03-15',
        baseSalary: 82000,
        currencyCode: 'TRY',
      })

      await HrEmployee.createMany([
        {
          name: 'Elif Kaya',
          jobTitle: 'Kurumsal Satış Yöneticisi',
          departmentId: d2.id,
          email: 'elif.kaya@atlas.dev',
          phone: '+90 533 234 5678',
          workLocation: 'Merkez Ofis - Levent',
          employmentType: 'full_time',
          status: 'active',
          hireDate: '2022-06-01',
          baseSalary: 78000,
          currencyCode: 'TRY',
        },
        {
          name: 'Burak Demir',
          jobTitle: 'Yazılım Mimarı',
          departmentId: d3.id,
          email: 'burak.demir@atlas.dev',
          phone: '+90 534 345 6789',
          workLocation: 'Merkez Ofis - Levent',
          employmentType: 'full_time',
          status: 'active',
          hireDate: '2021-09-10',
          baseSalary: 95000,
          currencyCode: 'TRY',
        },
        {
          name: 'Zeynep Şahin',
          jobTitle: 'Mali İşler Sorumlusu',
          departmentId: d4.id,
          email: 'zeynep.sahin@atlas.dev',
          phone: '+90 535 456 7890',
          workLocation: 'Merkez Ofis - Levent',
          employmentType: 'full_time',
          status: 'active',
          hireDate: '2024-01-08',
          baseSalary: 68000,
          currencyCode: 'TRY',
        },
      ])

      await HrLeave.create({
        employeeId: emp1.id,
        leaveType: 'annual',
        startDate: today,
        endDate: '2026-09-04',
        days: 5,
        status: 'approved',
        notes: 'Yıllık izin kullanımı.',
      })
    }

    // Backfill base salaries on existing demo employees if 0 & seed 2026 TR public holidays
    const demoSalaryMap: Record<string, number> = {
      'ahmet.yilmaz@atlas.dev': 82000,
      'elif.kaya@atlas.dev': 78000,
      'burak.demir@atlas.dev': 95000,
      'zeynep.sahin@atlas.dev': 68000,
    }
    for (const [email, salary] of Object.entries(demoSalaryMap)) {
      const emp = await HrEmployee.findBy('email', email)
      if (emp && Number(emp.baseSalary || 0) === 0) {
        emp.baseSalary = salary
        emp.currencyCode = 'TRY'
        await emp.save()
      }
    }

    const trHolidays2026 = [
      { name: 'Yılbaşı', holidayDate: '2026-01-01', isHalfDay: false },
      {
        name: '23 Nisan Ulusal Egemenlik ve Çocuk Bayramı',
        holidayDate: '2026-04-23',
        isHalfDay: false,
      },
      { name: '1 Mayıs Emek ve Dayanışma Günü', holidayDate: '2026-05-01', isHalfDay: false },
      {
        name: '19 Mayıs Atatürk’ü Anma, Gençlik ve Spor Bayramı',
        holidayDate: '2026-05-19',
        isHalfDay: false,
      },
      {
        name: '15 Temmuz Demokrasi ve Millî Birlik Günü',
        holidayDate: '2026-07-15',
        isHalfDay: false,
      },
      { name: '30 Ağustos Zafer Bayramı', holidayDate: '2026-08-30', isHalfDay: false },
      { name: '29 Ekim Cumhuriyet Bayramı', holidayDate: '2026-10-29', isHalfDay: false },
    ]
    for (const h of trHolidays2026) {
      await HrPublicHoliday.firstOrCreate(
        { holidayDate: h.holidayDate },
        {
          name: h.name,
          holidayDate: h.holidayDate,
          year: 2026,
          isHalfDay: h.isHalfDay,
          isRecurring: true,
        }
      )
    }

    // 12. Projects, Tasks & Timesheets
    const projectCount = await Project.query().count('* as total')
    if (Number(projectCount[0].$extras.total) === 0) {
      const devEmp = await HrEmployee.findBy('name', 'Burak Demir')
      const salesEmp = await HrEmployee.findBy('name', 'Elif Kaya')
      const customerMehmet = await Contact.findBy('name', 'Mehmet Yılmaz')

      const prj1 = await Project.create({
        name: 'Atlas SCADA v3.0 Entegrasyon Projesi',
        code: 'PRJ-2026-001',
        contactId: customerMehmet?.id || null,
        managerId: devEmp?.id || null,
        status: 'in_progress',
        priority: 3,
        budget: 350000,
        startDate: today,
        deadline: '2026-11-30',
        description:
          'SCADA sunucu mimarisi, Modbus TCP saha kontrolcüsü entegrasyonu ve web arayüzü geliştirmesi.',
        tags: ['SCADA', 'Ar-Ge', 'Entegrasyon'],
      })

      const t1 = await ProjectTask.create({
        projectId: prj1.id,
        title: 'Modbus TCP Haberleşme Sürücüsü Geliştirme',
        description: 'PLC donanımları ile gerçek zamanlı veri okuma sürücüsü mimarisi.',
        assignedTo: devEmp?.id || null,
        stage: 'in_progress',
        priority: 3,
        estimatedHours: 40,
        spentHours: 16,
        deadline: '2026-09-15',
        isCompleted: false,
      })

      await ProjectTask.create({
        projectId: prj1.id,
        title: 'Kullanıcı Arayüzü & Alarm Paneli Tasarımı',
        description: 'Edge.js ve Tailwind ile dinamik canlı telemetri ekranları.',
        assignedTo: devEmp?.id || null,
        stage: 'todo',
        priority: 2,
        estimatedHours: 24,
        spentHours: 0,
        deadline: '2026-09-30',
        isCompleted: false,
      })

      await ProjectTask.create({
        projectId: prj1.id,
        title: 'Teknik Şartname & Saha Mimari Dokümantasyonu',
        description: 'Müşteri onayına sunulacak teknik mimari teslim belgesi.',
        assignedTo: salesEmp?.id || null,
        stage: 'done',
        priority: 1,
        estimatedHours: 12,
        spentHours: 12,
        deadline: today,
        isCompleted: true,
      })

      if (devEmp) {
        await ProjectTimesheet.createMany([
          {
            projectId: prj1.id,
            taskId: t1.id,
            employeeId: devEmp.id,
            date: today,
            hours: 8,
            description: 'Modbus TCP paket ayrıştırıcı kodlandı ve birim testleri yapıldı.',
          },
          {
            projectId: prj1.id,
            taskId: t1.id,
            employeeId: devEmp.id,
            date: today,
            hours: 8,
            description: 'Saha simülatörü ile eşzamanlı bağlantı stres testi gerçekleştirildi.',
          },
        ])
      }
    }

    // 13. Product Pricelists & Tiered Rules
    let plWholesale = await ProductPricelist.findBy('code', 'PL-WHOLESALE')
    if (!plWholesale) {
      plWholesale = await ProductPricelist.create({
        name: 'Toptan Satış Fiyat Listesi (%15 İskonto)',
        code: 'PL-WHOLESALE',
        currency: 'TRY',
        discountPolicy: 'with_discount',
        isActive: true,
        notes: '10+ adet alımlarda otomatik %15 iskonto uygular.',
      })

      await PricelistItem.create({
        pricelistId: plWholesale.id,
        productId: null, // Tüm ürünler
        minQuantity: 10,
        computePrice: 'percentage',
        percentDiscount: 15,
      })
    }

    let plVip = await ProductPricelist.findBy('code', 'PL-VIP')
    if (!plVip) {
      plVip = await ProductPricelist.create({
        name: 'VIP Distribütör Fiyat Listesi (%25 İskonto)',
        code: 'PL-VIP',
        currency: 'TRY',
        discountPolicy: 'with_discount',
        isActive: true,
        notes: 'Stratejik kurumsal bayiler ve 50+ adet siparişler için.',
      })

      await PricelistItem.create({
        pricelistId: plVip.id,
        productId: null,
        minQuantity: 50,
        computePrice: 'percentage',
        percentDiscount: 25,
      })
    }

    // 14. Stock Lots & Expiration Dates
    let lot1 = await StockLot.findBy('name', 'LOT-2026-08-A')
    if (!lot1 && p1) {
      await StockLot.create({
        name: 'LOT-2026-08-A',
        productId: p1.id,
        expirationDate: DateTime.fromISO('2028-12-31'),
        onHand: 20,
        notes: 'Fabrika 1. Parti PLC Üretimi',
      })
    }

    let lot2 = await StockLot.findBy('name', 'LOT-2026-08-B')
    if (!lot2 && p2) {
      await StockLot.create({
        name: 'LOT-2026-08-B',
        productId: p2.id,
        expirationDate: DateTime.fromISO('2027-06-30'),
        onHand: 45,
        notes: 'Almanya İthal Lazer Sensör Partisi',
      })
    }

    // 15. Payment Terms (Vade & Ödeme Koşulları)
    let termImmediate = await PaymentTerm.findBy('name', 'Peşin (Nakit / Havale)')
    if (!termImmediate) {
      termImmediate = await PaymentTerm.create({
        name: 'Peşin (Nakit / Havale)',
        code: 'IMMEDIATE',
        description: 'Sipariş veya fatura anında tam tahsilat.',
        isActive: true,
      })
      await PaymentTermLine.create({
        paymentTermId: termImmediate.id,
        valueType: 'percent',
        value: 100,
        days: 0,
      })
    }

    let term30 = await PaymentTerm.findBy('name', '30 Gün Net')
    if (!term30) {
      term30 = await PaymentTerm.create({
        name: '30 Gün Net',
        code: 'NET30',
        description: 'Fatura tarihinden 30 gün sonra tek seferde ödeme.',
        isActive: true,
      })
      await PaymentTermLine.create({
        paymentTermId: term30.id,
        valueType: 'percent',
        value: 100,
        days: 30,
      })
    }

    let term3Inst = await PaymentTerm.findBy('name', '3 Eşit Taksit (30-60-90 Gün)')
    if (!term3Inst) {
      term3Inst = await PaymentTerm.create({
        name: '3 Eşit Taksit (30-60-90 Gün)',
        code: '3x30',
        description: '30, 60 ve 90 günlük vadelerle 3 eşit taksitte ödeme.',
        isActive: true,
      })
      await PaymentTermLine.createMany([
        { paymentTermId: term3Inst.id, valueType: 'percent', value: 33.33, days: 30 },
        { paymentTermId: term3Inst.id, valueType: 'percent', value: 33.33, days: 60 },
        { paymentTermId: term3Inst.id, valueType: 'percent', value: 33.34, days: 90 },
      ])
    }

    // 16. Helpdesk Stages, SLAs & Demo Tickets
    let stageNew = await HelpdeskStage.findBy('name', 'Yeni Talep')
    if (!stageNew) {
      stageNew = await HelpdeskStage.create({
        name: 'Yeni Talep',
        sequence: 10,
        isCloseStage: false,
        color: 'blue',
      })
      const stageProg = await HelpdeskStage.create({
        name: 'İnceleniyor',
        sequence: 20,
        isCloseStage: false,
        color: 'amber',
      })
      await HelpdeskStage.create({
        name: 'Müşteri Yanıtı Bekleniyor',
        sequence: 30,
        isCloseStage: false,
        color: 'purple',
      })
      const stageDone = await HelpdeskStage.create({
        name: 'Çözümlendi',
        sequence: 40,
        isCloseStage: true,
        color: 'emerald',
      })

      let slaUrgent = await HelpdeskSla.create({
        name: 'Kritik / Acil SLA',
        priority: 'urgent',
        targetResponseHours: 1.0,
        targetResolveHours: 4.0,
        description: 'Üretim duruşu veya kritik sistem arızaları',
      })

      let slaStd = await HelpdeskSla.create({
        name: 'Standart / Orta SLA',
        priority: 'medium',
        targetResponseHours: 4.0,
        targetResolveHours: 24.0,
        description: 'Rutin teknik destek ve kullanım soruları',
      })

      await HelpdeskSla.create({
        name: 'Yüksek Öncelikli SLA',
        priority: 'high',
        targetResponseHours: 2.0,
        targetResolveHours: 12.0,
        description: 'Önemli iş aksaklıkları',
      })

      const cust1 = await Contact.findBy('name', 'Mehmet Yılmaz')
      const cust2 = await Contact.findBy('name', 'Can Özkan')

      await HelpdeskTicket.createMany([
        {
          code: 'TCK-2026-0001',
          title: 'PLC Modbus TCP Bağlantı Kopması Yaşanıyor',
          description:
            'Gebze fabrikasındaki 2 numaralı hatta PLC ünitesi 30 dakikada bir timeout hatası veriyor.',
          customerId: cust1?.id || null,
          customerName: cust1?.name || 'Mehmet Yılmaz',
          customerEmail: cust1?.email || 'mehmet@atlas.dev',
          assignedTo: 'Ahmet Yılmaz',
          stageId: stageProg.id,
          slaId: slaUrgent.id,
          priority: 'urgent',
          responseDeadline: now.plus({ hours: 1 }),
          resolveDeadline: now.plus({ hours: 4 }),
        },
        {
          code: 'TCK-2026-0002',
          title: 'SCADA Sunucu İstemci Lisans Aktivasyonu',
          description:
            'Yeni devreye alınan operatör paneli için SCADA istemci lisans anahtarı talep ediliyor.',
          customerId: cust2?.id || null,
          customerName: cust2?.name || 'Can Özkan',
          customerEmail: cust2?.email || 'can.ozkan@ozkanoto.com',
          assignedTo: 'Burak Demir',
          stageId: stageDone.id,
          slaId: slaStd.id,
          priority: 'medium',
          resolvedAt: now,
          closedAt: now,
          resolutionNotes: 'İstemci lisans anahtarı üretildi ve müşteriye e-posta ile iletildi.',
        },
      ])
    }

    // 17. Product Attributes & Values (Nitelikler & Varyant Değerleri)
    let attrColor = await ProductAttribute.findBy('name', 'Gövde Rengi')
    if (!attrColor) {
      attrColor = await ProductAttribute.create({ name: 'Gövde Rengi', sequence: 10 })
      await ProductAttributeValue.createMany([
        { attributeId: attrColor.id, name: 'Endüstriyel Gri', colorCode: '#64748b', sequence: 10 },
        { attributeId: attrColor.id, name: 'Mat Siyah', colorCode: '#1e293b', sequence: 20 },
        { attributeId: attrColor.id, name: 'Sinyal Sarısı', colorCode: '#eab308', sequence: 30 },
      ])
    }

    let attrVoltage = await ProductAttribute.findBy('name', 'Çalışma Voltajı')
    if (!attrVoltage) {
      attrVoltage = await ProductAttribute.create({ name: 'Çalışma Voltajı', sequence: 20 })
      await ProductAttributeValue.createMany([
        { attributeId: attrVoltage.id, name: '24V DC (Standart)', sequence: 10 },
        { attributeId: attrVoltage.id, name: '220V AC (Şebeke)', sequence: 20 },
        { attributeId: attrVoltage.id, name: '12V DC (Mobil/Akü)', sequence: 30 },
      ])
    }

    // 18. Stock Orderpoints (Otomatik İkmal Min-Max Kuralları)
    let op1 = await StockOrderpoint.findBy('productId', p1?.id || 1)
    if (!op1 && p1) {
      await StockOrderpoint.create({
        productId: p1.id,
        supplierId: ayse?.id || 2,
        minQty: 5,
        maxQty: 25,
        qtyMultiple: 1,
        leadDays: 5,
        autoTrigger: true,
      })
    }

    let op2 = await StockOrderpoint.findBy('productId', p2?.id || 2)
    if (!op2 && p2) {
      await StockOrderpoint.create({
        productId: p2.id,
        supplierId: ayse?.id || 2,
        minQty: 10,
        maxQty: 50,
        qtyMultiple: 5,
        leadDays: 3,
        autoTrigger: true,
      })
    }

    // 19. MRP Workcenters & BoM Operations
    let wcCnc = await MrpWorkcenter.findBy('code', 'WC-CNC-01')
    if (!wcCnc) {
      wcCnc = await MrpWorkcenter.create({
        code: 'WC-CNC-01',
        name: 'CNC 5 Eksen Lazer Kesim İstasyonu',
        costPerHour: 450.0,
        capacity: 1.0,
        timeEfficiency: 100.0,
        isActive: true,
        notes: '0.01 mm toleranslı lazer plaka kesim ve delme istasyonu.',
      })

      const wcAssy = await MrpWorkcenter.create({
        code: 'WC-ASSY-01',
        name: 'Elektronik Kart SMD Dizgi & Montaj Hattı',
        costPerHour: 300.0,
        capacity: 2.0,
        timeEfficiency: 100.0,
        isActive: true,
        notes: 'Robotik SMD dizgi ve lehimleme montaj bandı.',
      })

      const wcQc = await MrpWorkcenter.create({
        code: 'WC-QC-01',
        name: 'Kalite Kontrol & Fonksiyonel Test İstasyonu',
        costPerHour: 250.0,
        capacity: 1.0,
        timeEfficiency: 100.0,
        isActive: true,
        notes: 'Yüksek voltaj ve Modbus TCP fonksiyonel test laboratuvarı.',
      })

      if (bom1) {
        await BomOperation.createMany([
          {
            bomId: bom1.id,
            workcenterId: wcCnc.id,
            name: '1. PCB Plaket Kesimi & Şasi Hazırlığı',
            sequence: 10,
            durationMinutes: 15,
            description: 'Plaka lazer kesimi ve montaj deliklerinin delinmesi.',
          },
          {
            bomId: bom1.id,
            workcenterId: wcAssy.id,
            name: '2. SMD Komponent Dizgisi & Röle Montajı',
            sequence: 20,
            durationMinutes: 45,
            description: 'Yüzey montaj elemanları ve klemenslerin lehimlenmesi.',
          },
          {
            bomId: bom1.id,
            workcenterId: wcQc.id,
            name: '3. İzolasyon & Modbus TCP Fonksiyonel Testi',
            sequence: 30,
            durationMinutes: 20,
            description: '3000V dielektrik testi ve firmware yüklemesi.',
          },
        ])
      }
    }

    // 20. Tekdüzen Hesap Planı (Chart of Accounts)
    let acc100 = await AccountAccount.findBy('code', '100')
    if (!acc100) {
      acc100 = await AccountAccount.create({
        code: '100',
        name: 'Kasa Hesabı (Nakit TL)',
        type: 'asset',
        currency: 'TRY',
        reconcile: true,
        isActive: true,
      })
      const acc102 = await AccountAccount.create({
        code: '102',
        name: 'Bankalar Hesabı (Vadesiz TL)',
        type: 'asset',
        currency: 'TRY',
        reconcile: true,
        isActive: true,
      })
      await AccountAccount.create({
        code: '108',
        name: 'Diğer Hazır Değerler (POS Kart Alacakları)',
        type: 'asset',
        currency: 'TRY',
        reconcile: true,
        isActive: true,
      })
      const acc120 = await AccountAccount.create({
        code: '120',
        name: 'Alıcılar (Müşteri Ticari Alacakları)',
        type: 'asset',
        currency: 'TRY',
        reconcile: true,
        isActive: true,
      })
      await AccountAccount.create({
        code: '150',
        name: 'İlk Madde ve Malzeme Deposu',
        type: 'asset',
        currency: 'TRY',
        reconcile: true,
        isActive: true,
      })
      const acc153 = await AccountAccount.create({
        code: '153',
        name: 'Ticari Mallar Depo Envanteri',
        type: 'asset',
        currency: 'TRY',
        reconcile: true,
        isActive: true,
      })
      const acc191 = await AccountAccount.create({
        code: '191',
        name: 'İndirilecek KDV Hesabı (%20)',
        type: 'asset',
        currency: 'TRY',
        reconcile: true,
        isActive: true,
      })
      const acc320 = await AccountAccount.create({
        code: '320',
        name: 'Satıcılar (Tedarikçi Ticari Borçları)',
        type: 'liability',
        currency: 'TRY',
        reconcile: true,
        isActive: true,
      })
      await AccountAccount.create({
        code: '335',
        name: 'Personele Borçlar (Maaş & Masraf)',
        type: 'liability',
        currency: 'TRY',
        reconcile: true,
        isActive: true,
      })
      await AccountAccount.create({
        code: '360',
        name: 'Ödenecek Vergi ve Fonlar (Stopaj/Damga)',
        type: 'liability',
        currency: 'TRY',
        reconcile: true,
        isActive: true,
      })
      await AccountAccount.create({
        code: '361',
        name: 'Ödenecek Sosyal Güvenlik Kesintileri (SGK)',
        type: 'liability',
        currency: 'TRY',
        reconcile: true,
        isActive: true,
      })
      const acc391 = await AccountAccount.create({
        code: '391',
        name: 'Hesaplanan KDV Hesabı (%20)',
        type: 'liability',
        currency: 'TRY',
        reconcile: true,
        isActive: true,
      })
      const acc500 = await AccountAccount.create({
        code: '500',
        name: 'Ödenmiş Kuruluş Sermayesi',
        type: 'equity',
        currency: 'TRY',
        reconcile: false,
        isActive: true,
      })
      const acc600 = await AccountAccount.create({
        code: '600',
        name: 'Yurtiçi Satışlar Hasılatı',
        type: 'income',
        currency: 'TRY',
        reconcile: false,
        isActive: true,
      })
      await AccountAccount.create({
        code: '601',
        name: 'Yurtdışı Satışlar Hasılatı',
        type: 'income',
        currency: 'TRY',
        reconcile: false,
        isActive: true,
      })
      await AccountAccount.create({
        code: '621',
        name: 'Satılan Ticari Mallar Maliyeti (STMM)',
        type: 'expense',
        currency: 'TRY',
        reconcile: false,
        isActive: true,
      })
      await AccountAccount.create({
        code: '646',
        name: 'Kambiyo Kârları (Döviz Gelirleri)',
        type: 'income',
        currency: 'TRY',
        reconcile: false,
        isActive: true,
      })
      await AccountAccount.create({
        code: '656',
        name: 'Kambiyo Zararları (Döviz Giderleri)',
        type: 'expense',
        currency: 'TRY',
        reconcile: false,
        isActive: true,
      })
      await AccountAccount.create({
        code: '770',
        name: 'Genel Yönetim & İşletme Giderleri',
        type: 'expense',
        currency: 'TRY',
        reconcile: false,
        isActive: true,
      })

      // 21. Başlangıç Yevmiye Fişleri (Double-Entry Balanced Journals)
      // Fiş 1: Sermaye ve Kasa Girişi (₺250.000)
      const entry1 = await AccountJournalEntry.create({
        name: 'YEV-2026-0001',
        date: today,
        journalType: 'bank',
        ref: 'SERMAYE-01',
        notes: 'Şirket sermaye taahhüdü banka hesabına yatırıldı.',
        status: 'posted',
      })
      await AccountJournalItem.createMany([
        {
          entryId: entry1.id,
          accountId: acc102.id,
          name: 'Banka Mevduat Girişi',
          debit: 250000,
          credit: 0,
        },
        {
          entryId: entry1.id,
          accountId: acc500.id,
          name: 'Kuruluş Sermayesi',
          debit: 0,
          credit: 250000,
        },
      ])

      // Fiş 2: Müşteri Satış Faturası (INV-2026-0001) -> Toplam ₺69.480 (Matrah ₺57.900 + KDV ₺11.580)
      const entry2 = await AccountJournalEntry.create({
        name: 'YEV-2026-0002',
        date: today,
        journalType: 'sale',
        ref: 'INV-2026-0001',
        notes: 'Mehmet Yılmaz (Atlas Teknoloji) satış faturası tahakkuku.',
        status: 'posted',
      })
      await AccountJournalItem.createMany([
        {
          entryId: entry2.id,
          accountId: acc120.id,
          contactId: mehmet?.id || null,
          name: 'Müşteri Fatura Borcu',
          debit: 69480,
          credit: 0,
        },
        {
          entryId: entry2.id,
          accountId: acc600.id,
          name: 'Yurtiçi Cihaz ve Lisans Satışı',
          debit: 0,
          credit: 57900,
        },
        {
          entryId: entry2.id,
          accountId: acc391.id,
          name: 'Fatura KDV %20',
          debit: 0,
          credit: 11580,
        },
      ])

      // Fiş 3: Müşteri Ön Tahsilatı (₺20.000 EFT)
      const entry3 = await AccountJournalEntry.create({
        name: 'YEV-2026-0003',
        date: today,
        journalType: 'bank',
        ref: 'EFT-8849201',
        notes: 'Mehmet Yılmaz avans ödemesi tahsilatı.',
        status: 'posted',
      })
      await AccountJournalItem.createMany([
        {
          entryId: entry3.id,
          accountId: acc102.id,
          name: 'Banka Hesabına Gelen EFT',
          debit: 20000,
          credit: 0,
        },
        {
          entryId: entry3.id,
          accountId: acc120.id,
          contactId: mehmet?.id || null,
          name: 'Müşteri Cari Alacak Kaydı',
          debit: 0,
          credit: 20000,
        },
      ])

      // Fiş 4: Tedarikçi Alış Faturası (BILL-2026-0001) -> Toplam ₺26.400 (Gider ₺22.000 + İnd KDV ₺4.400)
      const entry4 = await AccountJournalEntry.create({
        name: 'YEV-2026-0004',
        date: today,
        journalType: 'purchase',
        ref: 'BILL-2026-0001',
        notes: 'Demir Elektronik hammadde alım faturası tahakkuku.',
        status: 'posted',
      })
      await AccountJournalItem.createMany([
        {
          entryId: entry4.id,
          accountId: acc153.id,
          name: 'Depo Hammadde Girişi',
          debit: 22000,
          credit: 0,
        },
        {
          entryId: entry4.id,
          accountId: acc191.id,
          name: 'İndirilecek KDV %20',
          debit: 4400,
          credit: 0,
        },
        {
          entryId: entry4.id,
          accountId: acc320.id,
          contactId: ayse?.id || null,
          name: 'Tedarikçi Fatura Alacak Kaydı',
          debit: 0,
          credit: 26400,
        },
      ])

      // Fiş 5: Tedarikçi Fatura Ödemesi (₺26.400 Bankadan)
      const entry5 = await AccountJournalEntry.create({
        name: 'YEV-2026-0005',
        date: today,
        journalType: 'bank',
        ref: 'DEK-9928172',
        notes: 'Demir Elektronik fatura bedeli bankadan ödendi.',
        status: 'posted',
      })
      await AccountJournalItem.createMany([
        {
          entryId: entry5.id,
          accountId: acc320.id,
          contactId: ayse?.id || null,
          name: 'Tedarikçi Borç Kapatma',
          debit: 26400,
          credit: 0,
        },
        {
          entryId: entry5.id,
          accountId: acc102.id,
          name: 'Banka Hesabından Havale Çıkışı',
          debit: 0,
          credit: 26400,
        },
      ])
    }

    // 22. Personel Yıllık İzin Hakedişleri (Leave Allocations)
    const empList = await HrEmployee.all()
    const currentYear = new Date().getFullYear()
    for (const emp of empList) {
      const existingAlloc = await HrLeaveAllocation.query()
        .where('employee_id', emp.id)
        .where('year', currentYear)
        .first()
      if (!existingAlloc) {
        const used = emp.name === 'Ahmet Yılmaz' ? 5 : 0
        await HrLeaveAllocation.create({
          employeeId: emp.id,
          year: currentYear,
          totalDays: 14,
          usedDays: used,
          remainingDays: 14 - used,
        })
      }
    }

    // 23. Personel Masraf Fişleri (HR Expenses)
    const expCount = await HrExpense.query().count('* as total')
    if (Number(expCount[0].$extras.total) === 0) {
      const devEmp = await HrEmployee.findBy('name', 'Burak Demir')
      const salesEmp = await HrEmployee.findBy('name', 'Elif Kaya')

      await HrExpense.createMany([
        {
          code: 'EXP-2026-0001',
          employeeId: devEmp?.id || 1,
          date: today,
          category: 'travel',
          name: 'Gebze Fabrika Saha Devreye Alma Ulaşım Masrafı',
          amount: 850,
          taxAmount: 170,
          receiptRef: 'TK-881923',
          status: 'approved',
          approvedBy: 'Ahmet Yılmaz',
          notes: 'PLC haberleşme testi için saha gidiş-dönüş taksi ve köprü geçiş bedeli.',
        },
        {
          code: 'EXP-2026-0002',
          employeeId: salesEmp?.id || 2,
          date: today,
          category: 'meals',
          name: 'Atlas Teknoloji Müşteri İş Yemeği',
          amount: 1650,
          taxAmount: 330,
          receiptRef: 'RST-55102',
          status: 'submitted',
          notes: 'SCADA projesi sözleşme aşaması müşteri ağırlama gideri.',
        },
        {
          code: 'EXP-2026-0003',
          employeeId: devEmp?.id || 1,
          date: today,
          category: 'supplies',
          name: 'Ar-Ge Laboratuvarı RS485 USB Dönüştürücü Kablo',
          amount: 450,
          taxAmount: 90,
          receiptRef: 'FAT-10291',
          status: 'paid',
          notes: 'Hızlı prototip geliştirme ve saha testi için sarf malzeme.',
        },
      ])
    }

    // 24. İşe Alım Pozisyonları & Aday Başvuruları (Recruitment Pipeline)
    let jobDev = await HrJobPosition.findBy('name', 'Kıdemli Gömülü Sistemler Mühendisi')
    if (!jobDev) {
      const devDept = await HrDepartment.findBy('name', 'Yazılım & Ar-Ge')
      const salesDept = await HrDepartment.findBy('name', 'Satış & İş Geliştirme')

      jobDev = await HrJobPosition.create({
        name: 'Kıdemli Gömülü Sistemler Mühendisi',
        departmentId: devDept?.id || null,
        expectedEmployees: 2,
        status: 'recruiting',
        description:
          'STM32 / ARM Cortex mimarisinde C/C++ firmware ve Modbus/CAN bus sürücü geliştirme.',
      })

      const jobSales = await HrJobPosition.create({
        name: 'Endüstriyel Otomasyon Satış Uzmanı',
        departmentId: salesDept?.id || null,
        expectedEmployees: 1,
        status: 'recruiting',
        description: 'Fabrika otomasyonu ve PLC/SCADA çözümleri kurumsal portföy yönetimi.',
      })

      await HrApplicant.createMany([
        {
          jobId: jobDev.id,
          name: 'Burcu Aydın',
          email: 'burcu.aydin@gmail.com',
          phone: '+90 532 999 1122',
          stage: 'interview',
          evaluationScore: 5,
          notes:
            '6 yıl gömülü Linux ve RTOS deneyimi var. Teknik mülakatı son derece başarılı geçti.',
        },
        {
          jobId: jobDev.id,
          name: 'Murat Aktaş',
          email: 'murat.aktas@gmail.com',
          phone: '+90 544 888 2233',
          stage: 'offer',
          evaluationScore: 4,
          notes: 'İş teklifi mektubu iletildi, yanıt bekleniyor.',
        },
        {
          jobId: jobSales.id,
          name: 'Ceren Yücel',
          email: 'ceren.yucel@hotmail.com',
          phone: '+90 535 777 3344',
          stage: 'initial',
          evaluationScore: 3,
          notes: 'B2B endüstriyel donanım satışında 3 yıl tecrübeli.',
        },
      ])
    }

    // 25. Dahili Depo Transferleri (Internal Stock Transfers)
    const trfCount = await StockTransfer.query().count('* as total')
    if (Number(trfCount[0].$extras.total) === 0 && p1 && raw1) {
      await StockTransfer.createMany([
        {
          reference: 'TRF-2026-0001',
          sourceLocationId: locMain.id,
          destLocationId: locSupplier.id,
          productId: p1.id,
          quantity: 5,
          status: 'ready',
          scheduledDate: today,
          notes: 'Fabrika saha test laboratuvarına aktarım.',
        },
        {
          reference: 'TRF-2026-0002',
          sourceLocationId: locSupplier.id,
          destLocationId: locMain.id,
          productId: raw1.id,
          quantity: 20,
          status: 'done',
          scheduledDate: today,
          doneDate: today,
          notes: 'Tedarikçi kabul alanından ana raflara aktarıldı.',
        },
      ])
    }

    // 26. Personel Maaş Bordroları (HR Payroll)
    const payslipCount = await HrPayslip.query().count('* as total')
    if (Number(payslipCount[0].$extras.total) === 0) {
      const allEmps = await HrEmployee.query().where('status', 'active')
      const period = today.substring(0, 7) // '2026-08'
      let index = 1

      for (const emp of allEmps) {
        let gross = 45000
        if (emp.jobTitle?.includes('Mühendis') || emp.jobTitle?.includes('Mimar')) {
          gross = 62000
        } else if (emp.jobTitle?.includes('Yönetici') || emp.jobTitle?.includes('Müdür')) {
          gross = 70000
        }

        const calc = payrollService.calculate(gross)
        const code = `PAY-${period.replace('-', '')}-${String(index).padStart(4, '0')}`

        await HrPayslip.create({
          code,
          employeeId: emp.id,
          period,
          grossSalary: calc.grossSalary,
          sgkWorker: calc.sgkWorker,
          unemploymentWorker: calc.unemploymentWorker,
          incomeTax: calc.incomeTax,
          stampTax: calc.stampTax,
          netSalary: calc.netSalary,
          sgkEmployer: calc.sgkEmployer,
          unemploymentEmployer: calc.unemploymentEmployer,
          totalCost: calc.totalCost,
          status: index === 1 ? 'paid' : index === 2 ? 'confirmed' : 'draft',
          paymentDate: index === 1 ? today : null,
          notes: `${period} dönemi resmi maaş tahakkuku.`,
        })

        index++
      }
    }

    // 27. Kasa & POS Satış Oturumları ve Örnek Kasa Satışı
    const posCount = await PosSession.query().count('* as total')
    if (Number(posCount[0].$extras.total) === 0 && p1 && p2) {
      const posSession = await PosSession.create({
        name: 'POS/2026/0001',
        cashierName: 'Admin Kasa Personeli',
        openingCash: 1500,
        closingCash: 0,
        totalSales: 33400,
        status: 'opened',
        openedAt: now,
        notes: 'Günlük perakende mağaza kasası.',
      })

      const posOrder = await PosOrder.create({
        ref: 'POS-ORD-2026-0001',
        sessionId: posSession.id,
        contactId: mehmet?.id || null,
        totalAmount: 33400,
        paymentMethod: 'credit_card',
        amountTendered: 33400,
        amountChange: 0,
        status: 'paid',
        orderDate: today,
        notes: 'Kasa tezgah satışı.',
      })

      await PosOrderLine.createMany([
        {
          orderId: posOrder.id,
          productId: p1.id,
          productName: p1.name,
          qty: 1,
          unitPrice: 24500,
          taxRate: 20,
          taxAmount: 4900,
          subtotal: 24500,
        },
        {
          orderId: posOrder.id,
          productId: p2.id,
          productName: p2.name,
          qty: 1,
          unitPrice: 8900,
          taxRate: 20,
          taxAmount: 1780,
          subtotal: 8900,
        },
      ])
    }

    // 28. Ekipman & Makine Bakım Talepleri (MRP Maintenance)
    const mntCount = await MaintenanceRequest.query().count('* as total')
    if (Number(mntCount[0].$extras.total) === 0) {
      const wcCNC = await MrpWorkcenter.findBy('code', 'WC-CNC-01')
      const wcSMD = await MrpWorkcenter.findBy('code', 'WC-SMD-01')

      await MaintenanceRequest.createMany([
        {
          code: 'MNT-2026-0001',
          name: 'CNC Freze #1 Mil Yağlaması & Yatak Boşluk Ayarı',
          workcenterId: wcCNC?.id || null,
          maintenanceType: 'preventive',
          technicianName: 'Ahmet Usta (Baş Teknisyen)',
          requestDate: today,
          scheduleDate: today,
          priority: 2,
          durationHours: 3,
          stage: 'in_progress',
          description: 'Aylık periyodik bakım kontrol listesi (ISO 9001 uyarınca).',
        },
        {
          code: 'MNT-2026-0002',
          name: 'SMD Dizgi Hattı Vakum Nozül Tıkanıklığı & Temizliği',
          workcenterId: wcSMD?.id || null,
          maintenanceType: 'corrective',
          technicianName: 'Murat Can (Elektronik Teknisyeni)',
          requestDate: today,
          scheduleDate: null,
          priority: 3,
          durationHours: 1.5,
          stage: 'new',
          description:
            'Hatta komponent alma hatası veriyor, acil nozül ultrasonik temizliği gerekli.',
        },
        {
          code: 'MNT-2026-0003',
          name: 'Dalga Lehimleme Kazanı Termokupl Değişimi',
          workcenterId: null,
          maintenanceType: 'preventive',
          technicianName: 'Ahmet Usta (Baş Teknisyen)',
          requestDate: today,
          scheduleDate: today,
          priority: 1,
          durationHours: 2,
          stage: 'repaired',
          description: 'Sıcaklık sensörü kalibre edildi ve fırın testi yapıldı.',
        },
      ])
    }

    // 29. Üretim Kalite Kontrol Test Noktaları (Quality Control)
    const qcCount = await QualityCheck.query().count('* as total')
    if (Number(qcCount[0].$extras.total) === 0 && p1 && p2) {
      const wcCNC = await MrpWorkcenter.findBy('code', 'WC-CNC-01')

      await QualityCheck.createMany([
        {
          code: 'QC-2026-0001',
          productId: p1.id,
          moId: mo1?.id || null,
          workcenterId: wcCNC?.id || null,
          title: 'PLC 24V DC Giriş Voltaj Toleransı & Güç Tüketimi',
          testType: 'measure',
          normValue: '24V ± 0.5V (< 450mA)',
          actualValue: '24.1V (380mA)',
          status: 'pass',
          inspectorName: 'Selin Yıldız (Kalite Mühendisi)',
          notes: 'Test laboratuvarı yük altında tam onay verdi.',
        },
        {
          code: 'QC-2026-0002',
          productId: p2.id,
          moId: null,
          workcenterId: null,
          title: '50m Lazer Mesafe Sensörü Kalibrasyon Doğrulaması',
          testType: 'measure',
          normValue: '± 1.0mm sapma',
          actualValue: '+0.3mm',
          status: 'pass',
          inspectorName: 'Selin Yıldız (Kalite Mühendisi)',
          notes: 'Optik mesafe kalibrasyon tezgahında test edildi.',
        },
        {
          code: 'QC-2026-0003',
          productId: p1.id,
          moId: mo1?.id || null,
          workcenterId: null,
          title: 'Yüksek Gerilim İzolasyon & Kaçak Akım Testi (Hipot)',
          testType: 'pass_fail',
          normValue: '1500V AC (Kaçak < 1mA)',
          actualValue: null,
          status: 'none',
          inspectorName: 'Kalite Kontrol Ekibi',
          notes: 'Seri üretim öncesi parti bazlı izolasyon testi bekleniyor.',
        },
      ])
    }
  }
}
