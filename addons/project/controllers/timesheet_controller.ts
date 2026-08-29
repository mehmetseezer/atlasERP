import type { HttpContext } from '@adonisjs/core/http'
import ProjectTimesheet from '../models/project_timesheet.ts'
import Project from '../models/project.ts'
import ProjectTask from '../models/project_task.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'
import audit from '../../../app/core/audit/audit_service.ts'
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
        q.whereLike('description', `%${searchQuery}%`)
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

    // Görev harcanan saatini otomatik güncelle
    if (taskId) {
      const task = await ProjectTask.find(taskId)
      if (task) {
        const allTaskTimesheets = await ProjectTimesheet.query().where('task_id', taskId)
        const newSpent = roundMoney(allTaskTimesheets.reduce((sum, ts) => sum + Number(ts.hours || 0), 0))
        task.spentHours = newSpent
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

      // Görev harcanan saatini güncelle
      if (taskId) {
        const task = await ProjectTask.find(taskId)
        if (task) {
          const allTaskTimesheets = await ProjectTimesheet.query().where('task_id', taskId)
          task.spentHours = roundMoney(allTaskTimesheets.reduce((sum, ts) => sum + Number(ts.hours || 0), 0))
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
}
