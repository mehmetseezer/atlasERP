import type { HttpContext } from '@adonisjs/core/http'
import ProjectTimesheet from '../models/project_timesheet.ts'
import Project from '../models/project.ts'
import ProjectTask from '../models/project_task.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'
import Invoice from '../../invoicing/models/invoice.ts'
import InvoiceLine from '../../invoicing/models/invoice_line.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import db from '@adonisjs/lucid/services/db'
import { roundMoney } from '../../../app/utils/money.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import { SYSTEM_DEFAULTS } from '../../base/constants.ts'

export default class TimesheetController {
  /**
   * ⏱️ Zaman Çizelgeleri & Çalışma Süreleri Listesi
   */
  async index({ request, view }: HttpContext) {
    const projectId = request.input('project_id')
    const employeeId = request.input('employee_id')
    const searchQuery = (request.input('q') || '').trim()

    let query = ProjectTimesheet.query()
      .preload('project')
      .preload('task')
      .preload('employee')
      .orderBy('date', 'desc')
      .orderBy('id', 'desc')

    if (projectId && projectId !== 'all' && !Number.isNaN(Number(projectId))) {
      query = query.where('project_id', Number(projectId))
    }

    if (employeeId && employeeId !== 'all' && !Number.isNaN(Number(employeeId))) {
      query = query.where('employee_id', Number(employeeId))
    }

    if (searchQuery) {
      query = query.where((q) => {
        q.whereILike('description', `%${searchQuery}%`)
      })
    }

    const timesheets = await query

    // İstatistikler
    const totalHours = roundMoney(timesheets.reduce((sum, t) => sum + Number(t.hours || 0), 0))
    const today = new Date().toISOString().split('T')[0]
    const todayHours = roundMoney(
      timesheets.filter((t) => t.date === today).reduce((sum, t) => sum + Number(t.hours || 0), 0)
    )

    const [projects, employees] = await Promise.all([
      Project.query().orderBy('name', 'asc'),
      HrEmployee.query().where('status', '!=', 'inactive').orderBy('name', 'asc'),
    ])

    const currentMonthPrefix = today.slice(0, 7)
    const monthHours = roundMoney(
      timesheets
        .filter((t) => String(t.date || '').startsWith(currentMonthPrefix))
        .reduce((sum, t) => sum + Number(t.hours || 0), 0)
    )
    const billableHours = roundMoney(
      timesheets
        .filter((t) => Boolean((t as { isBillable?: boolean }).isBillable ?? true))
        .reduce((sum, t) => sum + Number(t.hours || 0), 0)
    )
    const stats = {
      totalHours,
      todayHours,
      monthHours,
      billableHours,
      totalCount: timesheets.length,
    }

    return view.render('project::timesheets', {
      timesheets,
      stats,
      totalHours,
      todayHours,
      projects,
      employees,
      projectId: projectId || 'all',
      employeeId: employeeId || 'all',
      searchQuery,
    })
  }

  /**
   * ➕ Yeni Çalışma Saati Kaydet (Timesheet Girişi)
   */
  async store({ request, response, session }: HttpContext) {
    const projectId = Number(request.input('project_id'))
    const taskId = request.input('task_id') ? Number(request.input('task_id')) : null
    const employeeId = request.input('employee_id') ? Number(request.input('employee_id')) : null
    const date = request.input('date') || new Date().toISOString().split('T')[0]
    const hours = Math.max(0.1, Number(request.input('hours')) || 0)
    const description = (request.input('description') || '').trim()

    if (!projectId || Number.isNaN(projectId) || projectId <= 0 || hours <= 0) {
      session.flash('error', 'Lütfen geçerli bir proje ve çalışma saati giriniz.')
      return response.redirect().back()
    }

    const timesheet = await ProjectTimesheet.create({
      projectId,
      taskId: taskId && !Number.isNaN(taskId) && taskId > 0 ? taskId : null,
      employeeId: employeeId && !Number.isNaN(employeeId) && employeeId > 0 ? employeeId : null,
      date,
      hours: roundMoney(hours),
      description: description || null,
    })

    // Görev harcanan saatini SQL aggregate ile anında güncelle
    if (timesheet.taskId) {
      const task = await ProjectTask.find(timesheet.taskId)
      if (task) {
        const res = await db
          .from('project_timesheets')
          .where('task_id', task.id)
          .sum('hours as total')
        task.spentHours = roundMoney(Number(res[0]?.total ?? 0))
        await task.save()
      }
    }

    await audit.log({
      action: 'Çalışma Saati Girildi',
      module: 'project',
      entityType: 'project_timesheet',
      entityId: timesheet.id,
      summary: `${hours} saat çalışma kaydı eklendi.`,
      details: description || undefined,
    })

    session.flash('success', `${hours} saatlik çalışma kaydı başarıyla eklendi.`)
    const returnUrl = request.input('return_url') || `/project/${projectId}`
    return response.redirect(returnUrl)
  }

  /**
   * ❌ Çalışma Saati Kaydını Sil
   */
  async destroy({ params, request, response, session }: HttpContext) {
    const tsId = Number(params.id)
    if (!tsId || Number.isNaN(tsId) || tsId <= 0) {
      session.flash('error', 'Geçersiz kayıt ID.')
      return response.redirect('/project/timesheets')
    }

    const timesheet = await ProjectTimesheet.find(tsId)
    if (timesheet) {
      const taskId = timesheet.taskId
      const projectId = timesheet.projectId
      const hours = timesheet.hours
      await timesheet.delete()

      // Görev harcanan saatini SQL aggregate ile anında güncelle
      if (taskId) {
        const task = await ProjectTask.find(taskId)
        if (task) {
          const res = await db
            .from('project_timesheets')
            .where('task_id', taskId)
            .sum('hours as total')
          task.spentHours = roundMoney(Number(res[0]?.total ?? 0))
          await task.save()
        }
      }

      await audit.log({
        action: 'Çalışma Saati Silindi',
        module: 'project',
        entityType: 'project_timesheet',
        entityId: tsId,
        summary: `${hours} saatlik çalışma kaydı silindi.`,
      })

      session.flash('success', 'Çalışma saati kaydı silindi.')
      const returnUrl = request.input('return_url') || `/project/${projectId}`
      return response.redirect(returnUrl)
    }

    return response.redirect('/project/timesheets')
  }

  /**
   * ⚡ Zaman Çizelgesinden Müşteri Satış Faturası Oluştur (Timesheet Billing)
   */
  async createInvoiceFromTimesheets({ request, response, session }: HttpContext) {
    const projectId = Number(request.input('project_id'))
    const hourlyRate = Math.max(1, Number(request.input('hourly_rate')) || 1250)

    if (!projectId || Number.isNaN(projectId) || projectId <= 0) {
      session.flash('error', 'Lütfen faturalandırılacak projeyi seçiniz.')
      return response.redirect().back()
    }

    const project = await Project.find(projectId)
    if (!project || !project.contactId) {
      session.flash(
        'error',
        'Bu projeye bağlı bir müşteri (Cari) bulunmuyor. Lütfen önce proje müşterisini tanımlayınız.'
      )
      return response.redirect().back()
    }

    const timesheets = await ProjectTimesheet.query().where('project_id', projectId)
    const totalHours = timesheets.reduce((sum, t) => sum + Number(t.hours || 0), 0)

    if (totalHours <= 0) {
      session.flash('error', 'Faturalandırılacak kayıtlı çalışma saati bulunamadı.')
      return response.redirect().back()
    }

    const untaxedAmount = roundMoney(totalHours * hourlyRate)
    const vatRate = SYSTEM_DEFAULTS.defaultVatRate
    const taxAmount = roundMoney(untaxedAmount * vatRate)
    const totalAmount = roundMoney(untaxedAmount + taxAmount)

    const today = new Date().toISOString().split('T')[0]

    const invoice = await db.transaction(async (trx) => {
      const ref = await generateSequence(Invoice, {
        prefix: 'INV',
        year: new Date().getFullYear(),
        padding: 4,
        column: 'ref',
        client: trx,
      })

      const createdInvoice = await Invoice.create(
        {
          ref,
          type: 'out_invoice',
          contactId: project.contactId!,
          invoiceDate: today,
          dueDate: today,
          status: 'draft',
          paymentState: 'not_paid',
          sourceDocument: project.code,
          untaxedAmount,
          taxAmount,
          totalAmount,
          amountPaid: 0,
          amountResidual: totalAmount,
          notes: `[${project.code}] ${project.name} projesi kapsamında ${totalHours} saatlik mühendislik ve geliştirme eforu faturalandırması.`,
        },
        { client: trx }
      )

      const defaultProduct =
        (await ProductTemplate.query().where('type', 'service').first()) ||
        (await ProductTemplate.first())

      const productId = defaultProduct ? defaultProduct.id : 1

      await InvoiceLine.create(
        {
          invoiceId: createdInvoice.id,
          productId: productId,
          productName: `${project.name} — Adam/Saat Hizmet Bedeli (${totalHours} Saat)`,
          qty: totalHours,
          unitPrice: hourlyRate,
          taxRate: vatRate * 100,
          taxAmount,
          subtotal: totalAmount,
        },
        { client: trx }
      )

      return createdInvoice
    })

    // ⚡ Genel Muhasebe Çift Taraflı Yevmiye Kaydı
    try {
      const { default: generalLedgerService } =
        await import('../../invoicing/services/general_ledger_service.ts')
      await generalLedgerService.createJournalFromInvoice(invoice.id)
    } catch {
      // sessizce devam et
    }

    await audit.log({
      action: 'Efor Faturası Üretildi',
      module: 'project',
      entityType: 'invoice',
      entityId: invoice.id,
      summary: `[${project.code}] projesi için [${invoice.ref}] müşteri faturası (₺${totalAmount.toLocaleString('tr-TR')}) üretildi.`,
    })

    session.flash(
      'success',
      `[${project.code}] projesi için [${invoice.ref}] müşteri faturası başarıyla oluşturuldu.`
    )
    return response.redirect(`/invoicing/${invoice.id}`)
  }
}
