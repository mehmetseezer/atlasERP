import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import projectOperationsService from '../services/project_operations_service.ts'
import projectEnterpriseService from '../services/project_enterprise_service.ts'
import type { ProjectExpenseCategory } from '../models/project_expense.ts'
import type { ResourceBookingType } from '../models/project_resource_booking.ts'
import type { ContractBillingMethod } from '../models/project_contract.ts'
import type { MilestoneStatus } from '../models/project_milestone.ts'
import type { RaidEntryType, RaidStatus } from '../models/project_risk.ts'

export default class ProjectOperationsController {
  /**
   * 1. Executive Cockpit (/)
   */
  async dashboard({ view, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const data = await projectOperationsService.getDashboardWorkspace(companyId)
    return view.render('project::dashboard', data)
  }

  /**
   * 2. Time Entries (/project/time-entries)
   */
  async timeEntries({ view, request }: HttpContext) {
    const projectIdRaw = request.input('project_id')
    const projectId = projectIdRaw && projectIdRaw !== 'all' ? Number(projectIdRaw) : null
    const status = request.input('status', 'all')
    const data = await projectOperationsService.getTimeEntriesWorkspace({
      projectId: Number.isFinite(projectId) ? projectId : null,
      status,
    })
    return view.render('project::time_entries', data)
  }

  async storeTimeEntry({ request, response, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const projectId = Number(request.input('project_id'))
    const hours = Number(request.input('hours', 0))
    if (!projectId || hours <= 0) {
      session.flash('error', 'Geçerli bir proje ve çalışma saati giriniz.')
      return response.redirect().back()
    }

    const entry = await projectOperationsService.createTimeEntry(companyId, {
      projectId,
      taskId: request.input('task_id') ? Number(request.input('task_id')) : null,
      employeeId: request.input('employee_id') ? Number(request.input('employee_id')) : null,
      date: String(request.input('date', '')),
      hours,
      billingType:
        request.input('billing_type') === 'non_chargeable' ? 'non_chargeable' : 'chargeable',
      description: String(request.input('description', '')).trim() || null,
    })

    await audit.log({
      module: 'project',
      action: 'Zaman Girişi Gönderildi',
      summary: `${entry.hours} saatlik zaman girişi onaya gönderildi.`,
      entityType: 'project_timesheet',
      entityId: entry.id,
    })

    session.flash('success', `${entry.hours} saatlik zaman girişi onaya gönderildi.`)
    return response.redirect(request.input('return_url') || '/project/time-entries')
  }

  async destroyTimeEntry({ params, request, response, session }: HttpContext) {
    const id = Number(params.id)
    await projectOperationsService.deleteTimeEntry(id)
    session.flash('success', 'Zaman girişi silindi.')
    return response.redirect(request.input('return_url') || '/project/time-entries')
  }

  /**
   * 3. Project Expenses (/project/expenses)
   */
  async expenses({ view, request }: HttpContext) {
    const status = request.input('status', 'all')
    const data = await projectOperationsService.getExpensesWorkspace(status)
    return view.render('project::expenses', data)
  }

  async storeExpense({ request, response, session }: HttpContext) {
    const projectId = Number(request.input('project_id'))
    const amount = Number(request.input('amount', 0))
    const description = String(request.input('description', '')).trim()

    if (!projectId || amount <= 0 || !description) {
      session.flash('error', 'Proje, tutar ve açıklama alanları zorunludur.')
      return response.redirect('/project/expenses')
    }

    const exp = await projectOperationsService.createExpense({
      projectId,
      employeeId: request.input('employee_id') ? Number(request.input('employee_id')) : null,
      category: String(request.input('category', 'travel')) as ProjectExpenseCategory,
      expenseDate: String(request.input('expense_date', '')),
      amount,
      isBillable: Boolean(request.input('is_billable')),
      description,
    })

    await audit.log({
      module: 'project',
      action: 'Proje Masrafı Gönderildi',
      summary: `${exp.code} — ₺${exp.amount} onaya gönderildi.`,
      entityType: 'project_expense',
      entityId: exp.id,
    })

    session.flash('success', `${exp.code} numaralı masraf kaydı onaya gönderildi.`)
    return response.redirect('/project/expenses')
  }

  /**
   * 4. Manager Approval Queue (/project/approvals)
   */
  async approvals({ view }: HttpContext) {
    const data = await projectOperationsService.getApprovalsWorkspace()
    return view.render('project::approvals', data)
  }

  async decideApproval({ params, request, response, session, auth }: HttpContext) {
    const kind = String(params.kind) === 'expense' ? 'expense' : 'time'
    const id = Number(params.id)
    const decision = String(request.input('decision')) === 'reject' ? 'reject' : 'approve'

    const user = (auth as { user?: { fullName?: string; email?: string } })?.user
    const approverName = user?.fullName || user?.email || 'Proje Yöneticisi'

    const res = await projectOperationsService.processApproval(kind, id, decision, approverName)

    await audit.log({
      module: 'project',
      action: decision === 'approve' ? 'Proje Onayı Verildi' : 'Proje Kaydı Reddedildi',
      summary: `${res.label} ${decision === 'approve' ? 'onaylandı ve Gerçekleşenler (Actuals) defterine işlendi' : 'reddedildi'}.`,
      entityType: kind === 'expense' ? 'project_expense' : 'project_timesheet',
      entityId: id,
    })

    session.flash(
      'success',
      decision === 'approve'
        ? `${res.label} onaylandı ve Gerçekleşenler defterine aktarıldı.`
        : `${res.label} reddedildi.`
    )
    return response.redirect('/project/approvals')
  }

  /**
   * 5. Resource Scheduling (/project/resources)
   */
  async resources({ view, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const data = await projectOperationsService.getResourcesWorkspace(companyId)
    return view.render('project::resources', data)
  }

  async storeResourceBooking({ request, response, session }: HttpContext) {
    const projectId = Number(request.input('project_id'))
    const employeeId = Number(request.input('employee_id'))
    const allocatedHours = Number(request.input('allocated_hours', 40))

    if (!projectId || !employeeId) {
      session.flash('error', 'Proje ve personel seçimi zorunludur.')
      return response.redirect('/project/resources')
    }

    const booking = await projectOperationsService.createResourceBooking({
      projectId,
      employeeId,
      roleName: String(request.input('role_name', 'Danışman')),
      bookingType: String(request.input('booking_type', 'hard')) as ResourceBookingType,
      startDate: String(request.input('start_date', '')),
      endDate: String(request.input('end_date', '')),
      allocatedHours,
    })

    await audit.log({
      module: 'project',
      action: 'Kaynak Ataması Oluşturuldu',
      summary: `Proje #${projectId} için ${allocatedHours} saatlik kaynak rezervasyonu yapıldı.`,
      entityType: 'project_resource_booking',
      entityId: booking.id,
    })

    session.flash('success', 'Kaynak planlama ataması kaydedildi.')
    const returnUrl = String(request.input('return_url') || '').trim()
    if (returnUrl && returnUrl.startsWith('/project/')) {
      return response.redirect(returnUrl)
    }
    return response.redirect('/project/resources')
  }

  /**
   * 6. Project Contracts & Milestones (/project/contracts)
   */
  async contracts({ view }: HttpContext) {
    const data = await projectOperationsService.getContractsWorkspace()
    return view.render('project::contracts', data)
  }

  async storeContract({ request, response, session }: HttpContext) {
    const projectId = Number(request.input('project_id'))
    const title = String(request.input('title', '')).trim()
    if (!projectId || !title) {
      session.flash('error', 'Proje ve sözleşme başlığı zorunludur.')
      return response.redirect('/project/contracts')
    }

    const ctr = await projectOperationsService.createContract({
      title,
      projectId,
      contactId: request.input('contact_id') ? Number(request.input('contact_id')) : null,
      billingMethod: String(
        request.input('billing_method', 'time_and_material')
      ) as ContractBillingMethod,
      contractValue: Number(request.input('contract_value', 0)),
      startDate: String(request.input('start_date', '')).trim() || null,
      endDate: String(request.input('end_date', '')).trim() || null,
      notes: String(request.input('notes', '')).trim() || null,
    })

    await audit.log({
      module: 'project',
      action: 'Proje Sözleşmesi Oluşturuldu',
      summary: `${ctr.code} — ${ctr.title} (₺${ctr.contractValue})`,
      entityType: 'project_contract',
      entityId: ctr.id,
    })

    session.flash('success', `${ctr.code} numaralı proje sözleşmesi oluşturuldu.`)
    return response.redirect('/project/contracts')
  }

  async storeMilestone({ request, response, session }: HttpContext) {
    const projectId = Number(request.input('project_id'))
    const title = String(request.input('title', '')).trim()
    if (!projectId || !title) {
      session.flash('error', 'Proje ve kilometre taşı başlığı zorunludur.')
      return response.redirect().back()
    }

    const ms = await projectEnterpriseService.createMilestone({
      projectId,
      title,
      dueDate: String(request.input('due_date', '')),
      billingAmount: Number(request.input('billing_amount', 0)),
      isBillable: Boolean(request.input('is_billable')),
      notes: String(request.input('notes', '')).trim() || null,
    })

    session.flash('success', `${ms.code} kilometre taşı eklendi.`)
    return response.redirect(request.input('return_url') || '/project/contracts')
  }

  async updateMilestoneStatus({ params, request, response, session, auth }: HttpContext) {
    const id = Number(params.id)
    const status = String(request.input('status', '')) as MilestoneStatus
    const user = (auth as { user?: { fullName?: string; email?: string } })?.user
    const ms = await projectEnterpriseService.transitionMilestone(
      id,
      status,
      user?.fullName || user?.email || 'Yönetici'
    )
    session.flash('success', `${ms.code}: ${ms.statusMeta.label}.`)
    return response.redirect().back()
  }

  /**
   * 7. Actuals Ledger & Proforma Invoicing (/project/actuals)
   */
  async actuals({ view, request }: HttpContext) {
    const type = request.input('type', 'all')
    const data = await projectOperationsService.getActualsWorkspace(type)
    return view.render('project::actuals', data)
  }

  async generateProforma({ request, response, session }: HttpContext) {
    const projectId = Number(request.input('project_id'))
    if (!projectId) {
      session.flash('error', 'Faturalanacak projeyi seçiniz.')
      return response.redirect('/project/actuals')
    }

    try {
      const invoice = await projectOperationsService.generateProformaInvoice(projectId)
      await audit.log({
        module: 'project',
        action: 'Proje Faturası Üretildi',
        summary: `${invoice.ref} taslak faturası Gerçekleşenler defterinden oluşturuldu.`,
        entityType: 'invoice',
        entityId: invoice.id,
      })
      session.flash('success', `${invoice.ref} taslak müşteri faturası başarıyla oluşturuldu.`)
      return response.redirect(`/invoicing/${invoice.id}`)
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Fatura üretilemedi.')
      return response.redirect('/project/actuals')
    }
  }

  /**
   * 8. RAID Log (/project/risks)
   */
  async risks({ view, request }: HttpContext) {
    const type = request.input('type', 'all')
    const data = await projectEnterpriseService.getRisksWorkspace(type)
    return view.render('project::risks', data)
  }

  async storeRisk({ request, response, session }: HttpContext) {
    const projectId = Number(request.input('project_id'))
    const title = String(request.input('title', '')).trim()
    if (!projectId || !title) {
      session.flash('error', 'Proje ve kayıt başlığı zorunludur.')
      return response.redirect().back()
    }

    const risk = await projectEnterpriseService.createRisk({
      projectId,
      ownerId: request.input('owner_id') ? Number(request.input('owner_id')) : null,
      entryType: String(request.input('entry_type', 'risk')) as RaidEntryType,
      title,
      probability: Number(request.input('probability', 3)),
      impact: Number(request.input('impact', 3)),
      financialImpact: Number(request.input('financial_impact', 0)),
      mitigationPlan: String(request.input('mitigation_plan', '')).trim() || null,
    })

    session.flash('success', `${risk.code} RAID kaydı oluşturuldu.`)
    return response.redirect(request.input('return_url') || '/project/risks')
  }

  async updateRiskStatus({ params, request, response, session }: HttpContext) {
    const id = Number(params.id)
    const status = String(request.input('status', '')) as RaidStatus
    const risk = await projectEnterpriseService.updateRiskStatus(id, status)
    session.flash('success', `${risk.code}: ${risk.statusMeta.label}.`)
    return response.redirect().back()
  }

  /**
   * 9. WBS Task Actions inside 360° Project Workspace
   */
  async storeWbsTask({ request, response, session }: HttpContext) {
    const projectId = Number(request.input('project_id'))
    const title = String(request.input('title', '')).trim()
    if (!projectId || !title) {
      session.flash('error', 'Proje ve görev başlığı zorunludur.')
      return response.redirect().back()
    }

    await projectOperationsService.createWbsTask({
      projectId,
      title,
      wbsCode: String(request.input('wbs_code', '')).trim() || null,
      roleName: String(request.input('role_name', 'Danışman')).trim(),
      assignedTo: request.input('assigned_to') ? Number(request.input('assigned_to')) : null,
      stage: String(request.input('stage', 'todo')),
      priority: Number(request.input('priority', 2)),
      estimatedHours: Number(request.input('estimated_hours', 8)),
      deadline: String(request.input('deadline', '')).trim() || null,
      billingType:
        request.input('billing_type') === 'non_chargeable'
          ? 'non_chargeable'
          : request.input('billing_type') === 'complimentary'
            ? 'complimentary'
            : 'chargeable',
    })

    session.flash('success', `"${title}" WBS görevi eklendi.`)
    return response.redirect(request.input('return_url') || `/project/${projectId}`)
  }

  async updateWbsTaskStage({ params, request, response, session }: HttpContext) {
    const id = Number(params.id)
    const stage = String(request.input('stage', 'todo'))
    await projectOperationsService.updateWbsTaskStage(id, stage)
    if (request.accepts(['json', 'html']) === 'json') {
      return response.ok({ ok: true, id, stage })
    }
    session.flash('success', 'Görev aşaması güncellendi.')
    return response.redirect().back()
  }

  async destroyWbsTask({ params, response, session }: HttpContext) {
    const projectId = await projectOperationsService.deleteWbsTask(Number(params.id))
    session.flash('success', 'WBS görevi silindi.')
    return response.redirect(`/project/${projectId}`)
  }
}
