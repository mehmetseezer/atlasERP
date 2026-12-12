import type { HttpContext } from '@adonisjs/core/http'
import Project from '../models/project.ts'
import ProjectActual from '../models/project_actual.ts'
import Contact from '../../contacts/models/contact.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'
import projectD365ParityService from '../services/project_d365_parity_service.ts'

export default class ProjectD365ParityController {
  // ── 1. Material Usage Logs ─────────────────────────────────────────────────
  async materials({ view, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const [materials, projects, employees] = await Promise.all([
      projectD365ParityService.listMaterials(companyId),
      Project.query().orderBy('name', 'asc'),
      HrEmployee.query().where('status', 'active').orderBy('name', 'asc'),
    ])

    const stats = {
      total: materials.length,
      pending: materials.filter((m) => m.approvalStatus === 'submitted').length,
      totalCost: materials.reduce((s, m) => s + Number(m.totalCost || 0), 0),
      totalSales: materials.reduce((s, m) => s + Number(m.totalSales || 0), 0),
    }

    return view.render('project::materials', { materials, projects, employees, stats })
  }

  async storeMaterial({ request, response, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const projectId = Number(request.input('project_id'))
    const itemName = (request.input('item_name') || '').trim()
    if (!projectId || !itemName) {
      session.flash('error', 'Proje ve malzeme adı zorunludur.')
      return response.redirect().back()
    }

    await projectD365ParityService.createMaterialUsage(companyId, {
      projectId,
      employeeId: request.input('employee_id') ? Number(request.input('employee_id')) : null,
      itemName,
      quantity: Number(request.input('quantity') || 1),
      unitCost: Number(request.input('unit_cost') || 0),
      unitPrice: Number(request.input('unit_price') || 0),
      usageDate: request.input('usage_date') || new Date().toISOString().split('T')[0],
      notes: request.input('notes'),
    })

    session.flash('success', 'Malzeme kullanım kaydı oluşturuldu ve onaya gönderildi.')
    return response.redirect('/project/materials')
  }

  async decideMaterial({ params, request, response, session }: HttpContext) {
    const decision = request.input('decision')
    if (!['approved', 'rejected', 'recalled'].includes(decision)) {
      session.flash('error', 'Geçersiz işlem.')
      return response.redirect().back()
    }
    await projectD365ParityService.decideMaterialUsage(Number(params.id), decision)
    session.flash(
      'success',
      decision === 'approved'
        ? 'Malzeme kullanımı onaylandı ve gerçekleşenlere aktarıldı.'
        : decision === 'recalled'
          ? 'Malzeme kaydı geri çağrıldı.'
          : 'Malzeme kaydı reddedildi.'
    )
    return response.redirect().back()
  }

  // ── 2. Subcontracts (Taşeronlar) ───────────────────────────────────────────
  async subcontracts({ view, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const [subcontracts, projects, vendors] = await Promise.all([
      projectD365ParityService.listSubcontracts(companyId),
      Project.query().orderBy('name', 'asc'),
      Contact.query().where('is_supplier', true).orderBy('name', 'asc'),
    ])

    const stats = {
      total: subcontracts.length,
      active: subcontracts.filter((s) => s.status === 'active').length,
      totalValue: subcontracts.reduce((s, item) => s + Number(item.contractValue || 0), 0),
      spentTotal: subcontracts.reduce((s, item) => s + Number(item.spentAmount || 0), 0),
    }

    return view.render('project::subcontracts', { subcontracts, projects, vendors, stats })
  }

  async storeSubcontract({ request, response, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const projectId = Number(request.input('project_id'))
    const title = (request.input('title') || '').trim()
    if (!projectId || !title) {
      session.flash('error', 'Proje ve taşeron sözleşme başlığı zorunludur.')
      return response.redirect().back()
    }

    await projectD365ParityService.createSubcontract(companyId, {
      title,
      projectId,
      vendorId: request.input('vendor_id') ? Number(request.input('vendor_id')) : null,
      contractType: request.input('contract_type') || 'time_and_material',
      contractValue: Number(request.input('contract_value') || 0),
      startDate: request.input('start_date') || null,
      endDate: request.input('end_date') || null,
      notes: request.input('notes'),
    })

    session.flash('success', 'Taşeron sözleşmesi oluşturuldu.')
    return response.redirect('/project/subcontracts')
  }

  async updateSubcontractStatus({ params, request, response, session }: HttpContext) {
    await projectD365ParityService.updateSubcontractStatus(
      Number(params.id),
      request.input('status') || 'completed'
    )
    session.flash('success', 'Taşeron sözleşme durumu güncellendi.')
    return response.redirect().back()
  }

  // ── 3. Resource Requests (Kaynak Talepleri) ────────────────────────────────
  async resourceRequests({ view, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const [requests, projects, employees] = await Promise.all([
      projectD365ParityService.listResourceRequests(companyId),
      Project.query().orderBy('name', 'asc'),
      HrEmployee.query().where('status', 'active').orderBy('name', 'asc'),
    ])

    const stats = {
      total: requests.length,
      open: requests.filter((r) => r.status === 'submitted' || r.status === 'in_review').length,
      fulfilled: requests.filter((r) => r.status === 'fulfilled').length,
      requestedHours: requests.reduce((s, r) => s + Number(r.requestedHours || 0), 0),
    }

    return view.render('project::resource_requests', { requests, projects, employees, stats })
  }

  async storeResourceRequest({ request, response, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const projectId = Number(request.input('project_id'))
    const roleName = (request.input('role_name') || '').trim()
    if (!projectId || !roleName) {
      session.flash('error', 'Proje ve talep edilen rol zorunludur.')
      return response.redirect().back()
    }

    await projectD365ParityService.createResourceRequest(companyId, {
      projectId,
      roleName,
      requiredSkills: request.input('required_skills'),
      requestedHours: Number(request.input('requested_hours') || 40),
      startDate: request.input('start_date') || new Date().toISOString().split('T')[0],
      endDate: request.input('end_date') || new Date().toISOString().split('T')[0],
      priority: request.input('priority') || 'normal',
      notes: request.input('notes'),
    })

    session.flash('success', 'Kaynak talebi Kaynak Yönetimine iletildi.')
    return response.redirect('/project/resource-requests')
  }

  async fulfillResourceRequest({ params, request, response, session }: HttpContext) {
    const employeeId = Number(request.input('employee_id'))
    if (!employeeId) {
      session.flash('error', 'Atanacak çalışanı seçin.')
      return response.redirect().back()
    }
    await projectD365ParityService.fulfillResourceRequest(Number(params.id), employeeId)
    session.flash('success', 'Kaynak talebi karşılandı ve otomatik rezervasyon oluşturuldu.')
    return response.redirect('/project/resource-requests')
  }

  // ── 4. Project Quotes (Proje Teklifleri) ───────────────────────────────────
  async quotes({ view, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const [quotes, projects, customers] = await Promise.all([
      projectD365ParityService.listQuotes(companyId),
      Project.query().orderBy('name', 'asc'),
      Contact.query().where('is_customer', true).orderBy('name', 'asc'),
    ])

    const stats = {
      total: quotes.length,
      won: quotes.filter((q) => q.status === 'won').length,
      pipelineAmount: quotes
        .filter((q) => q.status === 'draft' || q.status === 'sent')
        .reduce((s, q) => s + Number(q.quotedAmount || 0), 0),
      wonAmount: quotes
        .filter((q) => q.status === 'won')
        .reduce((s, q) => s + Number(q.quotedAmount || 0), 0),
    }

    return view.render('project::quotes', { quotes, projects, customers, stats })
  }

  async storeQuote({ request, response, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const title = (request.input('title') || '').trim()
    if (!title) {
      session.flash('error', 'Teklif başlığı zorunludur.')
      return response.redirect().back()
    }

    await projectD365ParityService.createQuote(companyId, {
      title,
      customerId: request.input('customer_id') ? Number(request.input('customer_id')) : null,
      projectId: request.input('project_id') ? Number(request.input('project_id')) : null,
      billingMethod: request.input('billing_method') || 'time_and_material',
      estimatedCost: Number(request.input('estimated_cost') || 0),
      quotedAmount: Number(request.input('quoted_amount') || 0),
      validUntil: request.input('valid_until') || null,
      notes: request.input('notes'),
    })

    session.flash('success', 'Proje teklifi oluşturuldu.')
    return response.redirect('/project/quotes')
  }

  async decideQuote({ params, request, response, session }: HttpContext) {
    const decision = request.input('decision')
    if (!['sent', 'won', 'lost'].includes(decision)) {
      session.flash('error', 'Geçersiz teklif durumu.')
      return response.redirect().back()
    }
    await projectD365ParityService.decideQuote(Number(params.id), decision)
    session.flash(
      'success',
      decision === 'won'
        ? 'Teklif kazanıldı ve otomatik olarak Proje Sözleşmesine dönüştürüldü.'
        : 'Teklif durumu güncellendi.'
    )
    return response.redirect('/project/quotes')
  }

  // ── 5. Billing Backlog & Proforma Invoices ─────────────────────────────────
  async billingBacklog({ view }: HttpContext) {
    const [actuals, projects] = await Promise.all([
      ProjectActual.query()
        .preload('project')
        .preload('employee')
        .orderBy('transaction_date', 'desc')
        .orderBy('id', 'desc'),
      Project.query().orderBy('name', 'asc'),
    ])

    const stats = {
      readyToInvoice: actuals
        .filter(
          (a) => a.transactionType === 'unbilled_sales' && a.billingStatus === 'ready_to_invoice'
        )
        .reduce((s, a) => s + Number(a.amount || 0), 0),
      billedSales: actuals
        .filter((a) => a.transactionType === 'billed_sales')
        .reduce((s, a) => s + Number(a.amount || 0), 0),
      totalCost: actuals
        .filter((a) => a.transactionType === 'cost')
        .reduce((s, a) => s + Number(a.amount || 0), 0),
      nonChargeable: actuals
        .filter((a) => a.billingType === 'non_chargeable' || a.billingType === 'complimentary')
        .reduce((s, a) => s + Number(a.amount || 0), 0),
    }

    return view.render('project::billing_backlog', { actuals, projects, stats })
  }

  async updateActualBilling({ params, request, response, session }: HttpContext) {
    try {
      await projectD365ParityService.updateActualBilling(
        Number(params.id),
        request.input('billing_status') || 'ready_to_invoice',
        request.input('billing_type') || 'chargeable'
      )
      session.flash('success', 'Faturalama kuyruğu statüsü güncellendi.')
    } catch (err: any) {
      session.flash('error', err.message || 'Güncelleme başarısız.')
    }
    return response.redirect().back()
  }

  async invoices({ view, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const [invoices, projects] = await Promise.all([
      projectD365ParityService.listProformaInvoices(companyId),
      Project.query().orderBy('name', 'asc'),
    ])

    const stats = {
      total: invoices.length,
      draftCount: invoices.filter((i) => i.status === 'draft').length,
      confirmedAmount: invoices
        .filter((i) => i.status === 'confirmed' || i.status === 'posted')
        .reduce((s, i) => s + Number(i.totalAmount || 0), 0),
      totalAmount: invoices.reduce((s, i) => s + Number(i.totalAmount || 0), 0),
    }

    return view.render('project::invoices', { invoices, projects, stats })
  }

  async createProformaInvoice({ request, response, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const projectId = Number(request.input('project_id'))
    if (!projectId) {
      session.flash('error', 'Proforma oluşturmak için proje seçin.')
      return response.redirect().back()
    }
    try {
      const proforma = await projectD365ParityService.createProformaFromBacklog(
        companyId,
        projectId
      )
      session.flash('success', `${proforma.code} numaralı Proforma Fatura taslağı oluşturuldu.`)
    } catch (err: any) {
      session.flash('error', err.message || 'Proforma oluşturulamadı.')
    }
    return response.redirect('/project/invoices')
  }

  async confirmProformaInvoice({ params, request, response, session }: HttpContext) {
    const status = request.input('status') || 'confirmed'
    await projectD365ParityService.confirmProformaInvoice(Number(params.id), status)
    session.flash(
      'success',
      status === 'posted'
        ? 'Proforma fatura kesinleştirilerek Muhasebe/Faturalama hattına aktarıldı.'
        : 'Proforma fatura durumu güncellendi.'
    )
    return response.redirect('/project/invoices')
  }

  // ── 6. Price Roles (Settings Tab) ──────────────────────────────────────────
  async storePriceRole({ request, response, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const roleName = (request.input('role_name') || '').trim()
    if (!roleName) {
      session.flash('error', 'Rol veya kategori adı zorunludur.')
      return response.redirect('/project/settings?tab=pricing')
    }
    await projectD365ParityService.createPriceRole(companyId, {
      roleName,
      category: request.input('category') || 'role',
      costRate: Number(request.input('cost_rate') || 0),
      salesRate: Number(request.input('sales_rate') || 0),
    })
    session.flash('success', 'Proje fiyat listesi kalemi eklendi.')
    return response.redirect('/project/settings?tab=pricing')
  }

  async destroyPriceRole({ params, response, session }: HttpContext) {
    await projectD365ParityService.destroyPriceRole(Number(params.id))
    session.flash('success', 'Fiyat listesi kalemi silindi.')
    return response.redirect('/project/settings?tab=pricing')
  }
}
