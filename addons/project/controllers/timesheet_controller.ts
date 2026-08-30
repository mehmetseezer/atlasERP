import type { HttpContext } from '@adonisjs/core/http'
import ProjectTimesheet from '../models/project_timesheet.ts'
import Project from '../models/project.ts'
import ProjectTask from '../models/project_task.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import db from '@adonisjs/lucid/services/db'
import { roundMoney } from '../../../app/utils/money.ts'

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

    if (projectId && projectId !== 'all') {
      query = query.where('project_id', Number(projectId))
    }

    if (employeeId && employeeId !== 'all') {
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

    return view.render('project::timesheets', {
      timesheets,
      totalHours,
      todayHours,
      projects,
      employees,
      projectId,
      employeeId,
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
    const hours = roundMoney(Number(request.input('hours')) || 0)
    const description = (request.input('description') || '').trim()

    if (!projectId || hours <= 0) {
      session.flash('error', 'Lütfen geçerli bir proje ve çalışma saati giriniz.')
      return response.redirect().back()
    }

    const timesheet = await ProjectTimesheet.create({
      projectId,
      taskId,
      employeeId,
      date,
      hours,
      description: description || null,
    })

    // Görev harcanan saatini SQL aggregate ile anında güncelle
    if (taskId) {
      const task = await ProjectTask.find(taskId)
      if (task) {
        const res = await db.from('project_timesheets').where('task_id', taskId).sum('hours as total')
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
    const timesheet = await ProjectTimesheet.find(params.id)
    if (timesheet) {
      const taskId = timesheet.taskId
      const projectId = timesheet.projectId
      const hours = timesheet.hours
      await timesheet.delete()

      // Görev harcanan saatini SQL aggregate ile anında güncelle
      if (taskId) {
        const task = await ProjectTask.find(taskId)
        if (task) {
          const res = await db.from('project_timesheets').where('task_id', taskId).sum('hours as total')
          task.spentHours = roundMoney(Number(res[0]?.total ?? 0))
          await task.save()
        }
      }

      await audit.log({
        action: 'Çalışma Saati Silindi',
        module: 'project',
        entityType: 'project_timesheet',
        entityId: Number(params.id),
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
    const hourlyRate = Number(request.input('hourly_rate')) || 1250

    if (!projectId) {
      session.flash('error', 'Lütfen faturalandırılacak projeyi seçiniz.')
      return response.redirect().back()
    }

    const project = await Project.find(projectId)
    if (!project || !project.contactId) {
      session.flash('error', 'Bu projeye bağlı bir müşteri (Cari) bulunmuyor. Lütfen önce proje müşterisini tanımlayınız.')
      return response.redirect().back()
    }

    const timesheets = await ProjectTimesheet.query().where('project_id', projectId)
    const totalHours = timesheets.reduce((sum, t) => sum + Number(t.hours || 0), 0)

    if (totalHours <= 0) {
      session.flash('error', 'Faturalandırılacak kayıtlı çalışma saati bulunamadı.')
      return response.redirect().back()
    }

    const untaxedAmount = roundMoney(totalHours * hourlyRate)
    const taxRate = 20
    const taxAmount = roundMoney(untaxedAmount * (taxRate / 100))
    const totalAmount = roundMoney(untaxedAmount + taxAmount)

    const Invoice = (await import('../../invoicing/models/invoice.ts')).default
    const InvoiceLine = (await import('../../invoicing/models/invoice_line.ts')).default
    const ProductTemplate = (await import('../../product/models/product_template.ts')).default
    const { generateSequence } = await import('../../../app/utils/sequence.ts')

    const ref = await generateSequence(Invoice, {
      prefix: 'INV',
      year: new Date().getFullYear(),
      padding: 4,
      column: 'ref',
    })

    const today = new Date().toISOString().split('T')[0]

    const invoice = await Invoice.create({
      ref,
      type: 'out_invoice',
      contactId: project.contactId,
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
    })

    const defaultProduct =
      (await ProductTemplate.query().where('type', 'service').first()) ||
      (await ProductTemplate.first())

    const productId = defaultProduct ? defaultProduct.id : 1

    await InvoiceLine.create({
      invoiceId: invoice.id,
      productId: productId,
      productName: `${project.name} — Adam/Saat Hizmet Bedeli (${totalHours} Saat)`,
      qty: totalHours,
      unitPrice: hourlyRate,
      taxRate,
      taxAmount,
      subtotal: totalAmount,
    })

    // ⚡ Genel Muhasebe Çift Taraflı Yevmiye Kaydı
    try {
      const generalLedgerService = (await import('../../invoicing/services/general_ledger_service.ts')).default
      await generalLedgerService.createJournalFromInvoice(invoice.id)
    } catch {
      // sessizce devam et
    }

    await audit.log({
      action: 'Efor Faturası Üretildi',
      module: 'project',
      entityType: 'invoice',
      entityId: invoice.id,
      summary: `[${project.code}] projesi için [${ref}] müşteri faturası (₺${totalAmount.toLocaleString('tr-TR')}) üretildi.`,
    })

    session.flash('success', `[${project.code}] projesi için [${ref}] müşteri faturası başarıyla oluşturuldu.`)
    return response.redirect(`/invoicing/${invoice.id}`)
  }
}

