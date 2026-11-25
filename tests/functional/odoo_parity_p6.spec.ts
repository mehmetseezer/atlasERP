import { test } from '@japa/runner'
import Contact from '../../addons/contacts/models/contact.ts'
import SalesOrder from '../../addons/sales/models/sales_order.ts'
import salesService from '../../addons/sales/services/sales_service.ts'
import MrpWorkcenter from '../../addons/mrp/models/mrp_workcenter.ts'
import ManufacturingOrder from '../../addons/mrp/models/manufacturing_order.ts'
import ManufacturingOrderOperation from '../../addons/mrp/models/manufacturing_order_operation.ts'
import MaintenanceRequest from '../../addons/mrp/models/maintenance_request.ts'
import QualityCheck from '../../addons/quality/models/quality_check.ts'
import mrpService from '../../addons/mrp/services/mrp_service.ts'
import uomService from '../../addons/product/services/uom_service.ts'
import Uom from '../../addons/product/models/uom.ts'
import HrEmployee from '../../addons/hr/models/hr_employee.ts'
import HrExpense from '../../addons/hr/models/hr_expense.ts'
import hrExpenseService from '../../addons/hr/services/hr_expense_service.ts'
import CrmLead from '../../addons/crm/models/crm_lead.ts'
import crmService from '../../addons/crm/services/crm_service.ts'
import HelpdeskTicket from '../../addons/helpdesk/models/helpdesk_ticket.ts'
import helpdeskService from '../../addons/helpdesk/services/helpdesk_service.ts'
import ProductTemplate from '../../addons/product/models/product_template.ts'

test.group(
  '🏛️ Odoo Functional Parity Phase 6 (Credit Limit, OEE, UoM Conversion, Billable Expenses & Auto-Assignment)',
  () => {
    test('P6.1: Sales & Contacts Credit Limit enforces risk holds when customer exposure exceeds defined limit', async ({
      assert,
    }) => {
      const contact = await Contact.create({
        name: `Riskli Müşteri A.Ş. ${Date.now()}`,
        useCreditLimit: true,
        creditLimit: 10000,
      })

      // 1. Kredi limit kontrolü başlangıçta serbest
      const check1 = await salesService.checkCreditLimit(contact.id, 5000)
      assert.isTrue(check1.allowed)
      assert.equal(check1.creditLimit, 10000)
      assert.equal(check1.totalExposure, 5000)

      // 2. 6.000 TL'lik sipariş oluştur ve onayla (Limit: 10.000 TL)
      const order1 = await SalesOrder.create({
        ref: `SO-${Date.now()}-1`,
        contactId: contact.id,
        orderDate: '2026-09-04',
        status: 'draft',
        totalAmount: 6000,
      })

      const confirm1 = await salesService.confirmOrderWithRiskCheck(order1.id)
      assert.isFalse(confirm1.onRiskHold)
      assert.equal(confirm1.order.status, 'confirmed')

      // 3. 5.000 TL'lik ikinci sipariş (Toplam Risk: 6.000 + 5.000 = 11.000 > 10.000 TL)
      const order2 = await SalesOrder.create({
        ref: `SO-${Date.now()}-2`,
        contactId: contact.id,
        orderDate: '2026-09-04',
        status: 'draft',
        totalAmount: 5000,
      })

      const confirm2 = await salesService.confirmOrderWithRiskCheck(order2.id)
      assert.isTrue(confirm2.onRiskHold)
      assert.equal(confirm2.order.status, 'risk_hold')
      assert.equal(confirm2.checkResult.excessAmount, 1000)

      // 4. Force seçeneği ile kredi limiti blokajı kaldırılabilir
      const confirmForced = await salesService.confirmOrderWithRiskCheck(order2.id, { force: true })
      assert.isFalse(confirmForced.onRiskHold)
      assert.equal(confirmForced.order.status, 'confirmed')
    })

    test('P6.2: MRP Workcenter OEE report calculates Availability, Performance, Quality and Overall Effectiveness', async ({
      assert,
    }) => {
      const unique = Date.now() + Math.floor(Math.random() * 1000)
      const workcenter = await MrpWorkcenter.create({
        name: `CNC Torna İstasyonu ${unique}`,
        code: `CNC-${unique}`,
        costPerHour: 500,
        capacity: 1,
        timeEfficiency: 100,
        isActive: true,
      })

      const product = await ProductTemplate.create({
        name: `Tornalanmış Parça ${unique}`,
        type: 'storable',
        status: 'active',
        cost: 50,
        price: 100,
      })

      const mo = await ManufacturingOrder.create({
        ref: `MO-OEE-${unique}`,
        productId: product.id,
        productQty: 10,
        orderDate: '2026-09-04',
        status: 'confirmed',
      })

      // 1. Operasyon süreleri (Planlanan 60 dk, Gerçekleşen 80 dk) -> Performance: 60/80 = 75%
      await ManufacturingOrderOperation.create({
        moId: mo.id,
        workcenterId: workcenter.id,
        name: 'Tornalama Operasyonu',
        sequence: 1,
        plannedDuration: 60,
        actualDuration: 80,
        status: 'done',
      })

      // 2. Bakım/Duruş süresi (0.5 saat = 30 dk) -> Availability: 80 / (80 + 30) = ~72.73%
      await MaintenanceRequest.create({
        code: `MNT-OEE-${unique}`,
        name: 'Rulman Arızası ve Onarımı',
        workcenterId: workcenter.id,
        maintenanceType: 'corrective',
        technicianName: 'Ahmet Usta',
        requestDate: '2026-09-04',
        priority: 3,
        durationHours: 0.5,
        stage: 'repaired',
      })

      // 3. Kalite Kontrol (2 adet Geçti, 0 Hata) -> Quality: 100%
      await QualityCheck.createMany([
        {
          code: `QC-OEE-1-${unique}`,
          productId: product.id,
          moId: mo.id,
          title: 'Ölçü Tolerans Kontrolü',
          operationType: 'manufacturing',
          testType: 'pass_fail',
          status: 'pass',
        },
        {
          code: `QC-OEE-2-${unique}`,
          productId: product.id,
          moId: mo.id,
          title: 'Yüzey Pürüzlülük Testi',
          operationType: 'manufacturing',
          testType: 'pass_fail',
          status: 'pass',
        },
      ])

      const oeeReport = await mrpService.calculateWorkcenterOee(workcenter.id)

      assert.equal(oeeReport.workcenterId, workcenter.id)
      assert.equal(oeeReport.totalPlannedMinutes, 60)
      assert.equal(oeeReport.totalActualMinutes, 80)
      assert.equal(oeeReport.totalDowntimeMinutes, 30)
      assert.equal(oeeReport.passedChecks, 2)
      assert.equal(oeeReport.totalChecks, 2)

      assert.equal(oeeReport.availability, 72.73)
      assert.equal(oeeReport.performance, 75)
      assert.equal(oeeReport.quality, 100)
      assert.equal(oeeReport.oee, 54.55) // (72.73 * 75 * 100) / 10000 = ~54.55%
    })

    test('P6.3: Product UoM Conversion engine accurately transforms quantities across units and categories', async ({
      assert,
    }) => {
      await uomService.ensureDefaultUoms()

      const unitUom = await Uom.findByOrFail('name', 'Adet')
      const dozenUom = await Uom.findByOrFail('name', 'Düzine (12 Adet)')
      const kgUom = await Uom.findByOrFail('name', 'Kilogram (kg)')
      const gramUom = await Uom.findByOrFail('name', 'Gram (g)')

      // 1. Adet -> Düzine (24 Adet = 2 Düzine)
      const dozens = await uomService.convert(24, unitUom.id, dozenUom.id)
      assert.equal(dozens, 2)

      // 2. Düzine -> Adet (3 Düzine = 36 Adet)
      const units = await uomService.convert(3, dozenUom.id, unitUom.id)
      assert.equal(units, 36)

      // 3. Kg -> Gram (2.5 Kg = 2500 Gram)
      const grams = await uomService.convert(2.5, kgUom.id, gramUom.id)
      assert.equal(grams, 2500)

      // 4. Gram -> Kg (750 Gram = 0.75 Kg)
      const kgs = await uomService.convert(750, gramUom.id, kgUom.id)
      assert.equal(kgs, 0.75)

      // 5. Farklı kategori dönüşümü hata fırlatmalıdır (Adet -> Kg)
      await assert.rejects(async () => {
        await uomService.convert(10, unitUom.id, kgUom.id)
      }, /Farklı ölçü birimi kategorileri arasında çevrim yapılamaz/)
    })

    test('P6.4: HR Billable Expense re-invoicing creates order line and updates sales order total', async ({
      assert,
    }) => {
      const employee = await HrEmployee.create({
        name: `Saha Mühendisi ${Date.now()}`,
        jobTitle: 'Teknik Servis Mühendisi',
        status: 'active',
      })

      const contact = await Contact.create({
        name: `Müşteri Firma ${Date.now()}`,
      })

      const salesOrder = await SalesOrder.create({
        ref: `SO-EXP-${Date.now()}`,
        contactId: contact.id,
        orderDate: '2026-09-04',
        status: 'draft',
        totalAmount: 5000,
      })

      // Onaylı Saha Masrafı (2.000 TL Otel & Ulaşım)
      const expense = await HrExpense.create({
        code: `EXP-${Date.now()}`,
        employeeId: employee.id,
        date: '2026-09-04',
        category: 'travel',
        name: 'Müşteri Saha Ziyareti Ulaşım ve Konaklama',
        amount: 2000,
        status: 'approved',
        isBillable: true,
        salesOrderId: salesOrder.id,
        contactId: contact.id,
        isInvoiced: false,
      })

      // Masrafı satış siparişine yansıt
      const result = await hrExpenseService.reinvoiceExpenseToSalesOrder(expense.id)

      assert.isTrue(result.expense.isInvoiced)
      assert.equal(result.orderLine.salesOrderId, salesOrder.id)
      assert.equal(Number(result.orderLine.unitPrice), 2000)
      assert.equal(Number(result.salesOrder.totalAmount), 7000) // 5000 + 2000 = 7000 TL
    })

    test('P6.5: CRM & Helpdesk Workload-based Auto-Assignment distributes leads and tickets to least loaded agents', async ({
      assert,
    }) => {
      const { default: User } = await import('../../app/models/user.ts')
      const unique = Date.now() + Math.floor(Math.random() * 1000)

      const userA = await User.create({
        fullName: `Satış Danışmanı A ${unique}`,
        email: `user_a_${unique}@atlas.local`,
        password: 'password123',
      })

      const userB = await User.create({
        fullName: `Satış Danışmanı B ${unique}`,
        email: `user_b_${unique}@atlas.local`,
        password: 'password123',
      })

      // User A için 2 adet aktif lead oluştur
      await CrmLead.createMany([
        {
          name: 'Lead 1',
          stage: 'new',
          userId: userA.id,
          assignedTo: userA.fullName,
          expectedRevenue: 1000,
        },
        {
          name: 'Lead 2',
          stage: 'qualified',
          userId: userA.id,
          assignedTo: userA.fullName,
          expectedRevenue: 2000,
        },
      ])

      // Yeni gelen lead boşta
      const newLead = await CrmLead.create({
        name: 'Yeni Müşteri Talebi',
        stage: 'new',
        expectedRevenue: 5000,
      })

      // Otomatik atama: User A (2 iş yükü), User B (0 iş yükü) -> User B seçilmelidir
      const leadAssign = await crmService.autoAssignLead(newLead.id, [
        { id: userA.id, name: userA.fullName || 'User A' },
        { id: userB.id, name: userB.fullName || 'User B' },
      ])
      assert.equal(leadAssign.assignedUserId, userB.id)
      assert.equal(leadAssign.assignedUserName, userB.fullName)

      // 2. Helpdesk Ticket Auto-Assignment Testi
      const defaultStage = await helpdeskService.getDefaultStage()

      // Agent 1 için 1 adet açık ticket oluştur
      await HelpdeskTicket.create({
        code: `TCK-ASG-1-${Date.now()}`,
        title: 'Açık Problem',
        assignedTo: 'Destek Temsilcisi 1',
        stageId: defaultStage.id,
        priority: 'medium',
      })

      // Yeni gelen bilet
      const newTicket = await HelpdeskTicket.create({
        code: `TCK-ASG-NEW-${Date.now()}`,
        title: 'Yeni Müşteri Arıza Bildirimi',
        stageId: defaultStage.id,
        priority: 'high',
      })

      // Otomatik atama: 'Destek Temsilcisi 1' (1 açık bilet), 'Destek Temsilcisi 2' (0 açık bilet) -> 'Destek Temsilcisi 2' seçilmeli
      const ticketAssign = await helpdeskService.autoAssignTicket(newTicket.id, [
        'Destek Temsilcisi 1',
        'Destek Temsilcisi 2',
      ])

      assert.equal(ticketAssign.assignedTo, 'Destek Temsilcisi 2')
    })
  }
)
