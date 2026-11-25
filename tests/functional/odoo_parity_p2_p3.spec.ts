import { test } from '@japa/runner'
import CrmLead from '../../addons/crm/models/crm_lead.ts'
import crmService from '../../addons/crm/services/crm_service.ts'
import Project from '../../addons/project/models/project.ts'
import ProjectTask from '../../addons/project/models/project_task.ts'
import HrEmployee from '../../addons/hr/models/hr_employee.ts'
import HrLeave from '../../addons/hr/models/hr_leave.ts'
import HrLeaveAllocation from '../../addons/hr/models/hr_leave_allocation.ts'
import HrLeaveController from '../../addons/hr/controllers/hr_leave_controller.ts'
import Contact from '../../addons/contacts/models/contact.ts'
import Currency from '../../addons/base/models/currency.ts'
import SalesOrder from '../../addons/sales/models/sales_order.ts'
import SalesOrderLine from '../../addons/sales/models/sales_order_line.ts'
import PortalController from '../../addons/portal/controllers/portal_controller.ts'
import ProductTemplate from '../../addons/product/models/product_template.ts'

test.group('🏛️ Odoo Functional Parity Phase 3 (P2 & P3: Supporting Modules & Portal)', () => {
  test('P2.1: CRM Weighted Forecast and Monthly Quota realization analytics work correctly', async ({
    assert,
  }) => {
    // 1. İki farklı aşamada fırsat oluştur
    await CrmLead.create({
      name: `CRM Fırsat 1 ${Date.now()}`,
      stage: 'qualified',
      expectedRevenue: 10000,
      probability: 30, // Ağırlıklı: 3.000 TL
    })

    await CrmLead.create({
      name: `CRM Fırsat 2 ${Date.now()}`,
      stage: 'proposition',
      expectedRevenue: 20000,
      probability: 70, // Ağırlıklı: 14.000 TL
    })

    const analytics = await crmService.calculateForecastAnalytics(100000)

    assert.isAbove(analytics.nominalRevenue, 0)
    assert.isAbove(analytics.weightedForecast, 0)
    assert.equal(analytics.monthlyQuota, 100000)
    assert.isAbove(analytics.quotaRealizationRate, 0)
    assert.isAbove(analytics.stageBreakdown.length, 0)
  })

  test('P2.2: Project Tasks support Milestone flags and sequential task dependencies', async ({
    assert,
  }) => {
    const project = await Project.create({
      name: `Test Proje P2 ${Date.now()}`,
      code: `PRJ-${Date.now()}`,
      status: 'in_progress',
      priority: 2,
    })

    // 1. Ana öncül görev
    const task1 = await ProjectTask.create({
      projectId: project.id,
      title: 'Mimari Tasarım ve Analiz',
      stage: 'done',
      priority: 2,
      estimatedHours: 10,
      spentHours: 8,
      isCompleted: true,
      progress: 100,
      isMilestone: false,
    })

    // 2. Kilometre taşı (Milestone) ve bağımlı görev
    const task2 = await ProjectTask.create({
      projectId: project.id,
      title: 'Faz 1 Canlıya Çıkış Kilometre Taşı',
      stage: 'todo',
      priority: 4,
      estimatedHours: 5,
      spentHours: 0,
      isCompleted: false,
      progress: 0,
      isMilestone: true,
      dependsOnTaskId: task1.id,
    })

    await task2.load('dependsOn')

    assert.isTrue(task2.isMilestone)
    assert.equal(task2.dependsOnTaskId, task1.id)
    assert.isNotNull(task2.dependsOn)
    assert.equal(task2.dependsOn.title, 'Mimari Tasarım ve Analiz')
  })

  test('P2.3: HR Leave request accurately deducts annual leave allocation balance', async ({
    assert,
  }) => {
    const currentYear = new Date().getFullYear()

    const employee = await HrEmployee.create({
      name: `Personel Test P2 ${Date.now()}`,
      jobTitle: 'Yazılım Mühendisi',
      employmentType: 'full_time',
      status: 'active',
      hireDate: '2025-01-01',
    })

    // Başlangıç 14 gün izin hakkı
    const alloc = await HrLeaveAllocation.create({
      employeeId: employee.id,
      year: currentYear,
      totalDays: 14,
      usedDays: 0,
      remainingDays: 14,
    })

    const controller = new HrLeaveController()
    const sessionMessages: Record<string, string> = {}
    const mockContext: any = {
      request: {
        input: (key: string) => {
          if (key === 'employee_id') return employee.id
          if (key === 'leave_type') return 'annual'
          if (key === 'start_date') return '2026-09-10'
          if (key === 'end_date') return '2026-09-12'
          if (key === 'days') return 3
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

    await controller.store(mockContext)

    await alloc.refresh()
    assert.equal(alloc.usedDays, 3)
    assert.equal(alloc.remainingDays, 11)

    const createdLeave = await HrLeave.query().where('employeeId', employee.id).first()
    assert.isNotNull(createdLeave)
    assert.equal(Number(createdLeave!.days), 3)

    await employee.refresh()
    assert.equal(employee.status, 'on_leave')
  })

  test('P3.1: B2B Customer Portal enables digital quotation signing and auto delivery creation', async ({
    assert,
  }) => {
    let customer = await Contact.query().where('is_customer', true).first()
    if (!customer) {
      customer = await Contact.create({
        name: `Portal Müşteri P3 ${Date.now()}`,
        isCustomer: true,
        email: 'portal-p3@atlas.test',
      })
    } else if (!customer.email) {
      customer.email = `portal-p3-${customer.id}@atlas.test`
      await customer.save()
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
      name: `Portal Satış Ürünü P3 ${Date.now()}`,
      type: 'storable',
      status: 'active',
      price: 1500,
    })

    // Taslak Teklif Oluştur
    const order = await SalesOrder.create({
      ref: `SO-PORTAL-${Date.now()}`,
      contactId: customer.id,
      orderDate: '2026-09-04',
      status: 'draft',
      currencyId: currency.id,
      currencyRate: 1,
      totalAmount: 1500,
      amountTotalCurrency: 1500,
    })

    const line = await SalesOrderLine.create({
      salesOrderId: order.id,
      productId: product.id,
      productName: product.name,
      qty: 1,
      unitPrice: 1500,
      subtotal: 1500,
      qtyDelivered: 0,
      qtyInvoiced: 0,
      invoiceStatus: 'to_invoice',
    })

    const controller = new PortalController()
    const sessionStore: Record<string, any> = {
      portal_contact_id: customer.id,
    }
    const sessionMessages: Record<string, string> = {}

    const mockContext: any = {
      auth: {
        user: {
          email: customer.email,
          isSuperuser: false,
        },
      },
      params: { id: order.id },
      request: {
        input: (key: string) => {
          if (key === 'signer_name') return 'Ahmet Yılmaz (Satınalma Müdürü)'
          return null
        },
      },
      response: {
        redirect: (path?: string) => ({ back: () => {}, toPath: () => path }),
      },
      session: {
        get: (k: string) => sessionStore[k],
        put: (k: string, v: any) => {
          sessionStore[k] = v
        },
        flash: (type: string, msg: string) => {
          sessionMessages[type] = msg
        },
      },
    }

    // Portal üzerinden imzala
    await controller.signOrder(mockContext)

    await order.refresh()
    assert.equal(order.status, 'confirmed')
    assert.include(order.notes || '', 'Ahmet Yılmaz')

    await line.refresh()
    assert.equal(Number(line.qtyDelivered), 1)
  })
})
