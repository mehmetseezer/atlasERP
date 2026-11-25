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

    if (
      selectedProjectId &&
      selectedProjectId !== 'all' &&
      !Number.isNaN(Number(selectedProjectId))
    ) {
      taskQuery = taskQuery.where('project_id', Number(selectedProjectId))
    }

    if (
      selectedAssigneeId &&
      selectedAssigneeId !== 'all' &&
      !Number.isNaN(Number(selectedAssigneeId))
    ) {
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
    const totalDays = Math.max(
      14,
      Math.ceil((maxDate.getTime() - minDate.getTime()) / (1000 * 60 * 60 * 24)) + 1
    )

    const dayNames = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt']
    const monthNames = [
      'Oca',
      'Şub',
      'Mar',
      'Nis',
      'May',
      'Haz',
      'Tem',
      'Ağu',
      'Eyl',
      'Eki',
      'Kas',
      'Ara',
    ]

    // ISO Hafta numarasını hesapla
    function getWeekNum(d: Date) {
      const target = new Date(d.valueOf())
      const dayNr = (d.getDay() + 6) % 7
      target.setDate(target.getDate() - dayNr + 3)
      const firstThursday = target.valueOf()
      target.setMonth(0, 1)
      if (target.getDay() !== 4) {
        target.setMonth(0, 1 + ((4 - target.getDay() + 7) % 7))
      }
      return 1 + Math.ceil((firstThursday - target.valueOf()) / 604800000)
    }

    // Günlük takvim sütunları
    const timelineDays: Array<{
      dateStr: string
      dayNum: number
      dayName: string
      monthName: string
      weekNum: number
      isToday: boolean
      isWeekend: boolean
    }> = []

    for (let i = 0; i < totalDays; i++) {
      const current = new Date(minDate)
      current.setDate(current.getDate() + i)

      const isToday = current.toDateString() === today.toDateString()
      const isWeekend = current.getDay() === 0 || current.getDay() === 6

      timelineDays.push({
        dateStr: current.toISOString().split('T')[0],
        dayNum: current.getDate(),
        dayName: dayNames[current.getDay()],
        monthName: monthNames[current.getMonth()],
        weekNum: getWeekNum(current),
        isToday,
        isWeekend,
      })
    }

    // Haftalık üst başlık grupları (Week Tier Header)
    const timelineWeeks: Array<{
      weekNum: number
      monthName: string
      dayCount: number
      label: string
    }> = []

    let currentWeekObj: {
      weekNum: number
      monthName: string
      dayCount: number
      label: string
    } | null = null

    for (const d of timelineDays) {
      if (!currentWeekObj || currentWeekObj.weekNum !== d.weekNum) {
        currentWeekObj = {
          weekNum: d.weekNum,
          monthName: d.monthName,
          dayCount: 1,
          label: `Hafta ${d.weekNum} (${d.monthName})`,
        }
        timelineWeeks.push(currentWeekObj)
      } else {
        currentWeekObj.dayCount++
      }
    }

    // Bugün çizgisinin yüzde konumu
    const todayDiff = Math.floor((today.getTime() - minDate.getTime()) / (1000 * 60 * 60 * 24))
    const todayLeftPercent = Math.max(0, Math.min(100, ((todayDiff + 0.5) / totalDays) * 100))

    // Görevlerin Gantt bar konumlarını (% offset & % width) hesapla
    const ganttTasks = tasks.map((t) => {
      let taskStart = t.startDate
        ? new Date(t.startDate)
        : t.deadline
          ? new Date(t.deadline)
          : new Date(today)
      let taskEnd = t.deadline ? new Date(t.deadline) : new Date(taskStart)

      if (taskEnd < taskStart) taskEnd = new Date(taskStart)

      // Start offset gün
      const startDiff = Math.max(
        0,
        Math.floor((taskStart.getTime() - minDate.getTime()) / (1000 * 60 * 60 * 24))
      )
      // Duration gün (en az 1 gün)
      const durationDays = Math.max(
        1,
        Math.ceil((taskEnd.getTime() - taskStart.getTime()) / (1000 * 60 * 60 * 24)) + 1
      )

      const leftPercent = Math.min(100, Math.max(0, (startDiff / totalDays) * 100))
      const widthPercent = Math.min(
        100 - leftPercent,
        Math.max(2, (durationDays / totalDays) * 100)
      )

      const isDelayed =
        !t.isCompleted && t.stage !== 'done' && t.deadline && new Date(t.deadline) < today
      const isMilestone =
        (t.title.toLowerCase().includes('milestone') ||
          t.title.toLowerCase().includes('teslim') ||
          t.title.toLowerCase().includes('onay')) &&
        durationDays <= 2

      // İsim Baş Harfleri & Avatar Rengi
      let initials = 'AT'
      let avatarBg = 'bg-slate-800 text-white'
      if (t.assignee && t.assignee.name) {
        const parts = t.assignee.name.trim().split(/\s+/)
        initials =
          parts.length > 1
            ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
            : parts[0].substring(0, 2).toUpperCase()
        const colors = [
          'bg-slate-900 text-white',
          'bg-blue-600 text-white',
          'bg-indigo-600 text-white',
          'bg-emerald-700 text-white',
          'bg-purple-700 text-white',
          'bg-pink-600 text-white',
        ]
        avatarBg = colors[(t.assignee.id || 0) % colors.length]
      }

      return {
        id: t.id,
        title: t.title,
        projectId: t.projectId,
        projectName: t.project ? t.project.name : 'Genel Proje',
        projectCode: t.project ? t.project.code : 'PRJ',
        assigneeName: t.assignee ? t.assignee.name : 'Atanmadı',
        assigneeId: t.assignedTo ?? null,
        assigneeInitials: initials,
        assigneeBg: avatarBg,
        hasAssignee: Boolean(t.assignedTo),
        description: t.description ?? '',
        stage: t.stage,
        priority: t.priority,
        progress: t.progress || (t.stage === 'done' ? 100 : t.stage === 'in_progress' ? 60 : 0),
        startDate: t.startDate || t.createdAt.toISODate() || '',
        deadline: t.deadline || '',
        deadlineDisplay: t.deadline
          ? `${new Date(t.deadline).getDate()} ${monthNames[new Date(t.deadline).getMonth()]}`
          : '',
        estimatedHours: t.estimatedHours,
        spentHours: t.spentHours,
        dependsOnId: t.dependsOnTaskId,
        dependsOnTitle: t.dependsOn ? t.dependsOn.title : null,
        leftPercent,
        widthPercent,
        durationDays,
        isDelayed,
        isMilestone,
      }
    })

    // Faz / Grup bazında yapılandır (Phases Grouping)
    const phases: Array<{
      id: string | number
      name: string
      tasks: typeof ganttTasks
    }> = []

    if (selectedProjectId && selectedProjectId !== 'all') {
      // Tek proje seçildiyse: Görevleri aşamalara/fazlara böl
      const phase1 = ganttTasks.filter((_, idx) => idx < Math.ceil(ganttTasks.length / 2))
      const phase2 = ganttTasks.filter((_, idx) => idx >= Math.ceil(ganttTasks.length / 2))

      if (phase1.length > 0) {
        phases.push({ id: 'phase-1', name: '1. Faz: Gereksinim Analizi & Planlama', tasks: phase1 })
      }
      if (phase2.length > 0) {
        phases.push({ id: 'phase-2', name: '2. Faz: Mimari Tasarım & Geliştirme', tasks: phase2 })
      }
      if (phases.length === 0) {
        phases.push({ id: 'phase-default', name: '1. Faz: Proje Görevleri', tasks: ganttTasks })
      }
    } else {
      // Tüm projeler: Proje bazında grupla
      const grouped = new Map<number, { name: string; tasks: typeof ganttTasks }>()
      for (const t of ganttTasks) {
        const pId = t.projectId || 0
        if (!grouped.has(pId)) {
          grouped.set(pId, { name: `${t.projectCode} — ${t.projectName}`, tasks: [] })
        }
        grouped.get(pId)!.tasks.push(t)
      }

      for (const [pId, grp] of grouped.entries()) {
        phases.push({ id: `prj-${pId}`, name: grp.name, tasks: grp.tasks })
      }

      if (phases.length === 0) {
        phases.push({ id: 'phase-all', name: 'Tüm Proje Görevleri', tasks: ganttTasks })
      }
    }

    return view.render('project::gantt', {
      projects,
      employees,
      selectedProjectId,
      selectedAssigneeId,
      timelineDays,
      timelineWeeks,
      todayLeftPercent,
      ganttTasks,
      phases,
      allTasks: tasks,
      totalDays,
      minDateStr: minDate.toISOString().split('T')[0],
    })
  }

  /**
   * ⚡ Görev Tarihlerini ve Bağımlılıklarını Güncelle
   */
  async updateDates({ params, request, response, session }: HttpContext) {
    const taskId = Number(params.id)
    const wantsJson =
      request.header('accept')?.includes('application/json') ||
      request.header('x-requested-with') === 'XMLHttpRequest'

    if (!taskId || Number.isNaN(taskId) || taskId <= 0) {
      if (wantsJson) {
        return response.status(400).json({ success: false, message: 'Geçersiz görev ID.' })
      }
      return response.redirect().back()
    }

    const task = await ProjectTask.find(taskId)
    if (!task) {
      if (wantsJson) {
        return response.status(404).json({ success: false, message: 'Görev bulunamadı.' })
      }
      session.flash('error', 'Görev bulunamadı.')
      return response.redirect().back()
    }

    const title = request.input('title')
    const assignedTo = request.input('assigned_to')
    const startDate = request.input('start_date')
    const deadline = request.input('deadline')
    const progress =
      request.input('progress') !== undefined ? Number(request.input('progress')) : task.progress
    const dependsOnTaskId = request.input('depends_on_task_id')
      ? Number(request.input('depends_on_task_id'))
      : null
    const stage = request.input('stage')

    if (title && typeof title === 'string' && title.trim()) {
      task.title = title.trim()
    }
    if (assignedTo !== undefined) {
      task.assignedTo =
        assignedTo && !Number.isNaN(Number(assignedTo)) && Number(assignedTo) > 0
          ? Number(assignedTo)
          : null
    }
    task.startDate = startDate || null
    task.deadline = deadline || null
    task.progress = Math.min(100, Math.max(0, progress))
    task.dependsOnTaskId = dependsOnTaskId && dependsOnTaskId !== task.id ? dependsOnTaskId : null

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

    if (wantsJson) {
      return response.json({
        success: true,
        message: `"${task.title}" zaman planı ve bağımlılıkları güncellendi.`,
        task: {
          id: task.id,
          title: task.title,
          startDate: task.startDate,
          deadline: task.deadline,
          progress: task.progress,
          stage: task.stage,
          dependsOnTaskId: task.dependsOnTaskId,
        },
      })
    }

    session.flash('success', `"${task.title}" zaman planı ve bağımlılıkları güncellendi.`)
    return response.redirect().back()
  }
}
