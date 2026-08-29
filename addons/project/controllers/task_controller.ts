import type { HttpContext } from '@adonisjs/core/http'
import ProjectTask from '../models/project_task.ts'
import Project from '../models/project.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'
import AuditLog from '../../base/models/audit_log.ts'

export default class TaskController {
  /**
   * Kanban Görev Panosu
   */
  async kanban({ request, view }: HttpContext) {
    const projectId = request.input('project_id')
    const assigneeId = request.input('assignee_id')
    const priority = request.input('priority')

    let query = ProjectTask.query().preload('project').preload('assignee').orderBy('id', 'desc')

    if (projectId && projectId !== 'all') {
      query = query.where('project_id', Number(projectId))
    }

    if (assigneeId && assigneeId !== 'all') {
      query = query.where('assigned_to', Number(assigneeId))
    }

    if (priority && priority !== 'all') {
      query = query.where('priority', Number(priority))
    }

    const tasks = await query

    // Kanban Sütunlarına Grupla
    const columns = {
      todo: tasks.filter((t) => t.stage === 'todo'),
      in_progress: tasks.filter((t) => t.stage === 'in_progress'),
      review: tasks.filter((t) => t.stage === 'review'),
      done: tasks.filter((t) => t.stage === 'done'),
    }

    const projects = await Project.query().orderBy('name', 'asc')
    const employees = await HrEmployee.query().where('status', 'active').orderBy('name', 'asc')

    const stats = {
      total: tasks.length,
      todo: columns.todo.length,
      inProgress: columns.in_progress.length,
      review: columns.review.length,
      done: columns.done.length,
    }

    return view.render('project::kanban', {
      columns,
      stats,
      projects,
      employees,
      projectId,
      assigneeId,
      priority,
    })
  }

  /**
   * Yeni Görev Ekle
   */
  async store({ request, response, session }: HttpContext) {
    const data = request.only([
      'project_id',
      'title',
      'description',
      'assigned_to',
      'stage',
      'priority',
      'estimated_hours',
      'spent_hours',
      'deadline',
    ])

    const task = await ProjectTask.create({
      projectId: Number(data.project_id),
      title: data.title,
      description: data.description || null,
      assignedTo: data.assigned_to ? Number(data.assigned_to) : null,
      stage: data.stage || 'todo',
      priority: data.priority ? Number(data.priority) : 2,
      estimatedHours: data.estimated_hours ? Number(data.estimated_hours) : 0,
      spentHours: data.spent_hours ? Number(data.spent_hours) : 0,
      deadline: data.deadline || null,
      isCompleted: data.stage === 'done',
    })

    await AuditLog.log({
      action: 'create',
      module: 'project_task',
      recordId: task.id,
      description: `Yeni Görev Açıldı: ${task.title}`,
    })

    session.flash('success', `"${task.title}" görevi eklendi.`)
    const returnUrl = request.input('return_url') || `/project/${task.projectId}`
    return response.redirect(returnUrl)
  }

  /**
   * Görev Aşamasını Güncelle (Kanban İlerlemesi)
   */
  async updateStage({ params, request, response, session }: HttpContext) {
    const task = await ProjectTask.find(params.id)
    if (!task) {
      return response.redirect('/project/tasks')
    }

    const nextStage = request.input('stage')
    if (['todo', 'in_progress', 'review', 'done'].includes(nextStage)) {
      task.stage = nextStage
      task.isCompleted = nextStage === 'done'
      await task.save()

      await AuditLog.log({
        action: 'update',
        module: 'project_task',
        recordId: task.id,
        description: `Görev Aşaması Değiştirildi: ${task.title} -> ${nextStage}`,
      })

      const stageLabels: Record<string, string> = {
        todo: 'Yapılacaklar',
        in_progress: 'Devam Edenler',
        review: 'İnceleme & Test',
        done: 'Tamamlananlar',
      }
      session.flash('success', `"${task.title}" görevi ${stageLabels[nextStage] || nextStage} aşamasına taşındı.`)
    }

    const returnUrl = request.input('return_url') || '/project/tasks'
    return response.redirect(returnUrl)
  }

  /**
   * Görev Sil
   */
  async destroy({ params, request, response, session }: HttpContext) {
    const task = await ProjectTask.find(params.id)
    if (task) {
      const title = task.title
      const projectId = task.projectId
      await task.delete()

      await AuditLog.log({
        action: 'delete',
        module: 'project_task',
        recordId: Number(params.id),
        description: `Görev Silindi: ${title}`,
      })

      session.flash('success', `"${title}" görevi silindi.`)
      const returnUrl = request.input('return_url') || `/project/${projectId}`
      return response.redirect(returnUrl)
    }
    return response.redirect('/project/tasks')
  }
}
