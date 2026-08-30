import type { HttpContext } from '@adonisjs/core/http'
import ProjectTask from '../models/project_task.ts'
import Project from '../models/project.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { isTaskStage } from '../constants.ts'

export default class GanttController {
  /**
   * 📊 İnteraktif Proje Gantt Şeması ve Zaman Çizelgesi
   */
  async index({ request, view }: HttpContext) {
    const selectedProjectId = request.input('project_id')
    const selectedAssigneeId = request.input('assignee_id')

    const projects = await Project.query().orderBy('name', 'asc')
    const employees = await HrEmployee.query().where('status', 'active').orderBy('name', 'asc')

    let taskQuery = ProjectTask.query()
      .preload('project')
      .preload('assignee')
      .preload('dependsOn')
      .orderBy('start_date', 'asc')
      .orderBy('deadline', 'asc')
      .orderBy('id', 'asc')

    if (selectedProjectId && selectedProjectId !== 'all') {
      taskQuery = taskQuery.where('project_id', Number(selectedProjectId))
    }

    if (selectedAssigneeId && selectedAssigneeId !== 'all') {
      taskQuery = taskQuery.where('assigned_to', Number(selectedAssigneeId))
    }

    const tasks = await taskQuery

    // 🗓️ Zaman Çizelgesi Aralıklarını Hesapla (Timeline Range)
    const today = new Date()
    today.setHours(0, 0, 0, 0)

    let minDate = new Date(today)
    minDate.setDate(minDate.getDate() - 3) // 3 gün öncesinden başlat

    let maxDate = new Date(today)
    maxDate.setDate(maxDate.getDate() + 27) // 27 gün sonrasına kadar (Toplam 30 gün)

    // Görevlerin tarihlerine göre minimum ve maksimum sınırları genişlet
    for (const t of tasks) {
      if (t.startDate) {
        const d = new Date(t.startDate)
        if (d < minDate) minDate = new Date(d)
      }
      if (t.deadline) {
        const d = new Date(t.deadline)
        if (d > maxDate) maxDate = new Date(d)
      }
    }

    // Toplam gün sayısı
    const totalDays = Math.max(14, Math.ceil((maxDate.getTime() - minDate.getTime()) / (1000 * 60 * 60 * 24)) + 1)

    // Günlük takvim sütunları
    const timelineDays: Array<{
      dateStr: string
      dayNum: number
      dayName: string
      isToday: boolean
      isWeekend: boolean
    }> = []

    const dayNames = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt']

    for (let i = 0; i < totalDays; i++) {
      const current = new Date(minDate)
      current.setDate(current.getDate() + i)

      const isToday = current.toDateString() === today.toDateString()
      const isWeekend = current.getDay() === 0 || current.getDay() === 6

      timelineDays.push({
        dateStr: current.toISOString().split('T')[0],
        dayNum: current.getDate(),
        dayName: dayNames[current.getDay()],
        isToday,
        isWeekend,
      })
    }

    // Görevlerin Gantt bar konumlarını (% offset & % width) hesapla
    const ganttTasks = tasks.map((t) => {
      let taskStart = t.startDate ? new Date(t.startDate) : (t.deadline ? new Date(t.deadline) : new Date(today))
      let taskEnd = t.deadline ? new Date(t.deadline) : new Date(taskStart)

      if (taskEnd < taskStart) taskEnd = new Date(taskStart)

      // Start offset gün
      const startDiff = Math.max(0, Math.floor((taskStart.getTime() - minDate.getTime()) / (1000 * 60 * 60 * 24)))
      // Duration gün (en az 1 gün)
      const durationDays = Math.max(1, Math.ceil((taskEnd.getTime() - taskStart.getTime()) / (1000 * 60 * 60 * 24)) + 1)

      const leftPercent = Math.min(100, Math.max(0, (startDiff / totalDays) * 100))
      const widthPercent = Math.min(100 - leftPercent, Math.max(2, (durationDays / totalDays) * 100))

      const isDelayed = !t.isCompleted && t.stage !== 'done' && t.deadline && new Date(t.deadline) < today

      return {
        id: t.id,
        title: t.title,
        projectId: t.projectId,
        projectName: t.project ? t.project.name : 'Genel',
        assigneeName: t.assignee ? t.assignee.name : 'Atanmamış',
        stage: t.stage,
        priority: t.priority,
        progress: t.progress || (t.stage === 'done' ? 100 : (t.stage === 'in_progress' ? 50 : 0)),
        startDate: t.startDate || t.createdAt.toISODate() || '',
        deadline: t.deadline || '',
        estimatedHours: t.estimatedHours,
        spentHours: t.spentHours,
        dependsOnId: t.dependsOnTaskId,
        dependsOnTitle: t.dependsOn ? t.dependsOn.title : null,
        leftPercent,
        widthPercent,
        durationDays,
        isDelayed,
      }
    })

    return view.render('project::gantt', {
      projects,
      employees,
      selectedProjectId,
      selectedAssigneeId,
      timelineDays,
      ganttTasks,
      allTasks: tasks,
      totalDays,
    })
  }

  /**
   * ⚡ Görev Tarihlerini ve Bağımlılıklarını Güncelle
   */
  async updateDates({ params, request, response, session }: HttpContext) {
    const task = await ProjectTask.find(params.id)
    if (!task) {
      session.flash('error', 'Görev bulunamadı.')
      return response.redirect().back()
    }

    const startDate = request.input('start_date')
    const deadline = request.input('deadline')
    const progress = request.input('progress') !== undefined ? Number(request.input('progress')) : task.progress
    const dependsOnTaskId = request.input('depends_on_task_id') ? Number(request.input('depends_on_task_id')) : null
    const stage = request.input('stage')

    task.startDate = startDate || null
    task.deadline = deadline || null
    task.progress = Math.min(100, Math.max(0, progress))
    task.dependsOnTaskId = dependsOnTaskId !== task.id ? dependsOnTaskId : null

    if (stage && isTaskStage(stage)) {
      task.stage = stage
      task.isCompleted = stage === 'done'
    }

    if (task.progress === 100) {
      task.stage = 'done'
      task.isCompleted = true
    }

    await task.save()

    await audit.log({
      action: 'Gantt Görev Planı Güncellendi',
      module: 'project',
      entityType: 'project_task',
      entityId: task.id,
      summary: `[${task.title}] Görev zaman çizelgesi güncellendi (${task.startDate || 'Belirtilmedi'} ➔ ${task.deadline || 'Belirtilmedi'}, İlerleme: %${task.progress}).`,
    })

    session.flash('success', `"${task.title}" zaman planı ve bağımlılıkları güncellendi.`)
    return response.redirect().back()
  }
}
