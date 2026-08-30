import type { HttpContext } from '@adonisjs/core/http'
import ProjectTask from '../models/project_task.ts'
import Project from '../models/project.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import {
  type TaskStage,
  isTaskStage,
  TASK_STAGE_DEFINITIONS,
  getTaskStageMeta,
  PRIORITY_DEFINITIONS,
} from '../constants.ts'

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
      taskStages: TASK_STAGE_DEFINITIONS,
      priorities: PRIORITY_DEFINITIONS,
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

    const stage: TaskStage = isTaskStage(data.stage) ? data.stage : 'todo'

    const task = await ProjectTask.create({
      projectId: Number(data.project_id),
      title: data.title,
      description: data.description || null,
      assignedTo: data.assigned_to ? Number(data.assigned_to) : null,
      stage,
      priority: data.priority ? Number(data.priority) : 2,
      estimatedHours: data.estimated_hours ? Number(data.estimated_hours) : 0,
      spentHours: data.spent_hours ? Number(data.spent_hours) : 0,
      deadline: data.deadline || null,
      isCompleted: stage === 'done',
    })

    await audit.log({
      action: 'Görev Oluşturuldu',
      module: 'project',
      entityType: 'project_task',
      entityId: task.id,
      summary: `Yeni Görev Açıldı: ${task.title}`,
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
    const wantsJson =
      request.header('accept')?.includes('application/json') ||
      request.header('x-requested-with') === 'XMLHttpRequest'

    if (!task) {
      if (wantsJson) {
        return response.status(404).json({ success: false, message: 'Görev bulunamadı.' })
      }
      return response.redirect('/project/tasks')
    }

    const nextStage = request.input('stage')
    if (isTaskStage(nextStage)) {
      const oldStage = task.stage
      task.stage = nextStage
      task.isCompleted = nextStage === 'done'
      if (nextStage === 'done') {
        task.progress = 100
      } else if (oldStage === 'done' && task.progress === 100) {
        task.progress = 50
      }
      await task.save()

      const oldMeta = getTaskStageMeta(oldStage)
      const newMeta = getTaskStageMeta(nextStage)

      await audit.log({
        action: 'Görev Aşaması Değişti',
        module: 'project',
        entityType: 'project_task',
        entityId: task.id,
        summary: `Görev Aşaması: "${task.title}" (${oldMeta.label} ➔ ${newMeta.label})`,
      })

      if (wantsJson) {
        return response.json({
          success: true,
          message: `Görev "${newMeta.label}" aşamasına taşındı.`,
          task: {
            id: task.id,
            stage: task.stage,
            isCompleted: task.isCompleted,
            progress: task.progress,
          },
        })
      }

      session.flash('success', `Görev "${newMeta.label}" aşamasına taşındı.`)
    }

    return response.redirect().back()
  }

  /**
   * Görevi Düzenle / Güncelle
   */
  async update({ params, request, response, session }: HttpContext) {
    const task = await ProjectTask.find(params.id)
    if (!task) {
      session.flash('error', 'Görev bulunamadı.')
      return response.redirect('/project/tasks')
    }

    const data = request.only([
      'title',
      'description',
      'assigned_to',
      'stage',
      'priority',
      'estimated_hours',
      'spent_hours',
      'deadline',
    ])

    task.title = data.title
    task.description = data.description || null
    task.assignedTo = data.assigned_to ? Number(data.assigned_to) : null
    
    if (isTaskStage(data.stage)) {
      task.stage = data.stage
      task.isCompleted = data.stage === 'done'
    }

    task.priority = data.priority ? Number(data.priority) : 2
    task.estimatedHours = data.estimated_hours ? Number(data.estimated_hours) : 0
    task.spentHours = data.spent_hours ? Number(data.spent_hours) : 0
    task.deadline = data.deadline || null

    await task.save()

    await audit.log({
      action: 'Görev Güncellendi',
      module: 'project',
      entityType: 'project_task',
      entityId: task.id,
      summary: `Görev Güncellendi: ${task.title}`,
    })

    session.flash('success', `"${task.title}" görevi güncellendi.`)
    const returnUrl = request.input('return_url') || `/project/${task.projectId}`
    return response.redirect(returnUrl)
  }

  /**
   * Görevi Sil
   */
  async destroy({ params, response, session }: HttpContext) {
    const task = await ProjectTask.find(params.id)
    if (task) {
      const title = task.title
      const projectId = task.projectId
      await task.delete()

      await audit.log({
        action: 'Görev Silindi',
        module: 'project',
        entityType: 'project_task',
        entityId: Number(params.id),
        summary: `Görev Silindi: ${title}`,
      })

      session.flash('success', `"${title}" görevi silindi.`)
      return response.redirect(`/project/${projectId}`)
    }

    return response.redirect('/project/tasks')
  }
}
