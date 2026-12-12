import db from '@adonisjs/lucid/services/db'
import Project from '../models/project.ts'
import ProjectActual from '../models/project_actual.ts'
import ProjectContract from '../models/project_contract.ts'
import ProjectResourceBooking from '../models/project_resource_booking.ts'
import ProjectMaterialUsage from '../models/project_material_usage.ts'
import ProjectSubcontract from '../models/project_subcontract.ts'
import ProjectResourceRequest from '../models/project_resource_request.ts'
import ProjectQuote from '../models/project_quote.ts'
import ProjectProformaInvoice from '../models/project_proforma_invoice.ts'
import ProjectPriceRole from '../models/project_price_role.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export class ProjectD365ParityService {
  // ── 1. Material Usage Logs (Malzeme Kullanımı) ─────────────────────────────
  async listMaterials(companyId: number) {
    return ProjectMaterialUsage.query()
      .where('company_id', companyId)
      .preload('project')
      .preload('task')
      .preload('employee')
      .orderBy('usage_date', 'desc')
      .orderBy('id', 'desc')
  }

  async createMaterialUsage(
    companyId: number,
    payload: {
      projectId: number
      taskId?: number | null
      employeeId?: number | null
      itemName: string
      quantity: number
      unitCost: number
      unitPrice: number
      usageDate: string
      notes?: string | null
    }
  ) {
    const qty = Math.max(0.01, Number(payload.quantity) || 1)
    const unitCost = Math.max(0, Number(payload.unitCost) || 0)
    const unitPrice = Math.max(0, Number(payload.unitPrice) || 0)
    return ProjectMaterialUsage.create({
      companyId,
      projectId: payload.projectId,
      taskId: payload.taskId || null,
      employeeId: payload.employeeId || null,
      itemName: payload.itemName.trim(),
      quantity: qty,
      unitCost,
      unitPrice,
      totalCost: Number((qty * unitCost).toFixed(2)),
      totalSales: Number((qty * unitPrice).toFixed(2)),
      usageDate: payload.usageDate || new Date().toISOString().split('T')[0],
      approvalStatus: 'submitted',
      notes: payload.notes?.trim() || null,
    })
  }

  async decideMaterialUsage(id: number, decision: 'approved' | 'rejected' | 'recalled') {
    const usage = await ProjectMaterialUsage.findOrFail(id)
    usage.approvalStatus = decision
    await usage.save()

    if (decision === 'approved') {
      const codeBase = `MAT-${usage.id}-${Date.now().toString().slice(-4)}`
      await ProjectActual.create({
        code: `${codeBase}-C`,
        projectId: usage.projectId,
        employeeId: usage.employeeId,
        transactionType: 'cost',
        transactionClass: 'material',
        transactionDate: usage.usageDate,
        quantity: Number(usage.quantity),
        unitPrice: Number(usage.unitCost),
        amount: Number(usage.totalCost),
        billingStatus: 'not_chargeable',
        billingType: 'non_chargeable',
        description: `Malzeme Maliyeti: ${usage.itemName}`,
      })

      if (Number(usage.totalSales) > 0) {
        await ProjectActual.create({
          code: `${codeBase}-S`,
          projectId: usage.projectId,
          employeeId: usage.employeeId,
          transactionType: 'unbilled_sales',
          transactionClass: 'material',
          transactionDate: usage.usageDate,
          quantity: Number(usage.quantity),
          unitPrice: Number(usage.unitPrice),
          amount: Number(usage.totalSales),
          billingStatus: 'ready_to_invoice',
          billingType: 'chargeable',
          description: `Malzeme Satışı: ${usage.itemName}`,
        })
      }
    }

    await audit.log({
      action:
        decision === 'approved'
          ? 'Onaylandı'
          : decision === 'recalled'
            ? 'Geri Çağrıldı'
            : 'Reddedildi',
      module: 'project',
      entityType: 'material_usage',
      entityId: usage.id,
      summary: `Malzeme Kullanımı (${usage.itemName}): ${decision}`,
    })
    return usage
  }

  // ── 2. Subcontracts (Taşeron Sözleşmeleri) ─────────────────────────────────
  async listSubcontracts(companyId: number) {
    return ProjectSubcontract.query()
      .where('company_id', companyId)
      .preload('project')
      .preload('vendor')
      .orderBy('id', 'desc')
  }

  async createSubcontract(
    companyId: number,
    payload: {
      title: string
      projectId: number
      vendorId?: number | null
      contractType: string
      contractValue: number
      startDate?: string | null
      endDate?: string | null
      notes?: string | null
    }
  ) {
    const code = `SUB-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`
    return ProjectSubcontract.create({
      companyId,
      code,
      title: payload.title.trim(),
      projectId: payload.projectId,
      vendorId: payload.vendorId || null,
      contractType: payload.contractType || 'time_and_material',
      contractValue: Math.max(0, Number(payload.contractValue) || 0),
      spentAmount: 0,
      startDate: payload.startDate || null,
      endDate: payload.endDate || null,
      status: 'active',
      notes: payload.notes?.trim() || null,
    })
  }

  async updateSubcontractStatus(id: number, status: string) {
    const sub = await ProjectSubcontract.findOrFail(id)
    sub.status = status
    await sub.save()
    return sub
  }

  // ── 3. Resource Requests (Kaynak Talepleri) ────────────────────────────────
  async listResourceRequests(companyId: number) {
    return ProjectResourceRequest.query()
      .where('company_id', companyId)
      .preload('project')
      .preload('assignedEmployee')
      .orderBy('id', 'desc')
  }

  async createResourceRequest(
    companyId: number,
    payload: {
      projectId: number
      roleName: string
      requiredSkills?: string | null
      requestedHours: number
      startDate: string
      endDate: string
      priority?: string
      notes?: string | null
    }
  ) {
    const code = `RRQ-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`
    return ProjectResourceRequest.create({
      companyId,
      code,
      projectId: payload.projectId,
      roleName: payload.roleName.trim(),
      requiredSkills: payload.requiredSkills?.trim() || null,
      requestedHours: Math.max(1, Number(payload.requestedHours) || 40),
      startDate: payload.startDate || new Date().toISOString().split('T')[0],
      endDate: payload.endDate || new Date().toISOString().split('T')[0],
      priority: payload.priority || 'normal',
      status: 'submitted',
      notes: payload.notes?.trim() || null,
    })
  }

  async fulfillResourceRequest(id: number, employeeId: number) {
    return db.transaction(async (trx) => {
      const req = await ProjectResourceRequest.query({ client: trx }).where('id', id).firstOrFail()
      req.assignedEmployeeId = employeeId
      req.status = 'fulfilled'
      await req.save()

      await ProjectResourceBooking.create(
        {
          projectId: req.projectId,
          employeeId,
          roleName: req.roleName,
          bookingType: 'hard',
          startDate: req.startDate,
          endDate: req.endDate,
          allocatedHours: Number(req.requestedHours),
        },
        { client: trx }
      )
      return req
    })
  }

  // ── 4. Project Quotes (Proje Teklifleri → Sözleşmeye Dönüşüm) ──────────────
  async listQuotes(companyId: number) {
    return ProjectQuote.query()
      .where('company_id', companyId)
      .preload('customer')
      .preload('project')
      .orderBy('id', 'desc')
  }

  async createQuote(
    companyId: number,
    payload: {
      title: string
      customerId?: number | null
      projectId?: number | null
      billingMethod: string
      estimatedCost: number
      quotedAmount: number
      validUntil?: string | null
      notes?: string | null
    }
  ) {
    const cost = Math.max(0, Number(payload.estimatedCost) || 0)
    const quoted = Math.max(0, Number(payload.quotedAmount) || 0)
    const margin = quoted > 0 ? Number((((quoted - cost) / quoted) * 100).toFixed(1)) : 0
    const code = `PRQ-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`

    return ProjectQuote.create({
      companyId,
      code,
      title: payload.title.trim(),
      customerId: payload.customerId || null,
      projectId: payload.projectId || null,
      billingMethod: payload.billingMethod || 'time_and_material',
      estimatedCost: cost,
      quotedAmount: quoted,
      expectedMarginPct: margin,
      validUntil: payload.validUntil || null,
      status: 'draft',
      notes: payload.notes?.trim() || null,
    })
  }

  async decideQuote(id: number, decision: 'sent' | 'won' | 'lost') {
    return db.transaction(async (trx) => {
      const quote = await ProjectQuote.query({ client: trx }).where('id', id).firstOrFail()
      quote.status = decision

      if (decision === 'won' && !quote.convertedContractId) {
        let projectId = quote.projectId
        if (!projectId) {
          const firstProject = await Project.query({ client: trx }).orderBy('id', 'asc').first()
          projectId = firstProject?.id || null
        }
        if (projectId) {
          const contract = await ProjectContract.create(
            {
              code: `CNT-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`,
              title: quote.title,
              projectId,
              contactId: quote.customerId,
              billingMethod:
                quote.billingMethod === 'fixed_price' ? 'fixed_price' : 'time_and_material',
              contractValue: Number(quote.quotedAmount || 0),
              billedAmount: 0,
              status: 'active',
              startDate: new Date().toISOString().split('T')[0],
            },
            { client: trx }
          )
          quote.convertedContractId = contract.id
        }
      }

      await quote.save()
      return quote
    })
  }

  // ── 5. Billing Backlog & Proforma Invoices ─────────────────────────────────
  async updateActualBilling(
    actualId: number,
    billingStatus: 'ready_to_invoice' | 'not_chargeable',
    billingType: 'chargeable' | 'non_chargeable' | 'complimentary'
  ) {
    const actual = await ProjectActual.findOrFail(actualId)
    if (actual.billingStatus === 'invoiced') {
      throw new Error('Faturalanmış gerçekleşen kayıt değiştirilemez.')
    }
    actual.billingStatus = billingType === 'chargeable' ? billingStatus : 'not_chargeable'
    actual.billingType = billingType
    await actual.save()
    return actual
  }

  async listProformaInvoices(companyId: number) {
    return ProjectProformaInvoice.query()
      .where('company_id', companyId)
      .preload('project')
      .preload('contract')
      .preload('customer')
      .orderBy('id', 'desc')
  }

  async createProformaFromBacklog(companyId: number, projectId: number) {
    return db.transaction(async (trx) => {
      const readyActuals = await ProjectActual.query({ client: trx })
        .where('project_id', projectId)
        .where('transaction_type', 'unbilled_sales')
        .where('billing_status', 'ready_to_invoice')
        .where('billing_type', 'chargeable')

      if (readyActuals.length === 0) {
        throw new Error(
          'Seçilen proje için faturaya hazır (Chargeable) gerçekleşen kayıt bulunamadı.'
        )
      }

      const project = await Project.query({ client: trx }).where('id', projectId).firstOrFail()
      const contract = await ProjectContract.query({ client: trx })
        .where('project_id', projectId)
        .orderBy('id', 'desc')
        .first()

      const subtotal = readyActuals.reduce((s, a) => s + Number(a.amount || 0), 0)
      const tax = Number((subtotal * 0.2).toFixed(2))
      const total = Number((subtotal + tax).toFixed(2))
      const today = new Date().toISOString().split('T')[0]

      const proforma = await ProjectProformaInvoice.create(
        {
          companyId,
          code: `PRF-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`,
          projectId,
          contractId: contract?.id || null,
          customerId: project.contactId || contract?.contactId || null,
          invoiceDate: today,
          dueDate: today,
          subtotalAmount: Number(subtotal.toFixed(2)),
          taxAmount: tax,
          totalAmount: total,
          status: 'draft',
          notes: `${readyActuals.length} adet onaylı gerçekleşen kalemden üretildi.`,
        },
        { client: trx }
      )

      for (const act of readyActuals) {
        act.billingStatus = 'invoiced'
        act.transactionType = 'billed_sales'
        act.proformaInvoiceId = proforma.id
        await act.save()
      }

      return proforma
    })
  }

  async confirmProformaInvoice(id: number, status: 'confirmed' | 'posted' | 'cancelled') {
    const proforma = await ProjectProformaInvoice.findOrFail(id)
    proforma.status = status
    await proforma.save()
    return proforma
  }

  // ── 6. Price Roles & Categories (Settings) ─────────────────────────────────
  async listPriceRoles(companyId: number) {
    return ProjectPriceRole.query()
      .where('company_id', companyId)
      .orderBy('category', 'asc')
      .orderBy('role_name', 'asc')
  }

  async createPriceRole(
    companyId: number,
    payload: { roleName: string; category: string; costRate: number; salesRate: number }
  ) {
    return ProjectPriceRole.create({
      companyId,
      roleName: payload.roleName.trim(),
      category: payload.category || 'role',
      costRate: Math.max(0, Number(payload.costRate) || 0),
      salesRate: Math.max(0, Number(payload.salesRate) || 0),
      currency: 'TRY',
      isActive: true,
    })
  }

  async destroyPriceRole(id: number) {
    const item = await ProjectPriceRole.findOrFail(id)
    await item.delete()
  }
}

export default new ProjectD365ParityService()
