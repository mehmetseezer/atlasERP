/**
 * Alpine.data('ganttTimeline') — drag, resize, selection and detail drawer for gantt_timeline.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */
import { __ } from '../lib/i18n.js'
import { cssRect } from '../lib/zoom.js'
import { getCsrfToken } from '../lib/csrf.js'

export function registerGanttTimeline(Alpine) {
  Alpine.data('ganttTimeline', function (initialData = {}) {
    return {
      tasks: initialData.tasks || [],
      timelineDays: initialData.timelineDays || [],
      timelineWeeks: initialData.timelineWeeks || [],
      totalDays: initialData.totalDays || 30,
      minDateStr: initialData.minDateStr || '',
      // Kaydetme adresi modülden gelir; ör. '/project/tasks/:id/gantt'. Verilmezse değişiklik yalnızca ekranda kalır.
      saveUrl: initialData.saveUrl || '',
      todayLeftPercent: initialData.todayLeftPercent || 50,

      // Zoom & Timeline Scale State
      zoomLevel: 100, // percentage 50 - 200
      columnWidth: 40, // px width per day column
      isFullscreen: false,

      // Controls State
      viewMode: 'hafta', // 'gun', 'hafta', 'ay'
      isFilterOpen: false,
      collapsedPhases: {},

      // Selection & Level 3 Task Detail Drawer State
      selectedTaskId: null,
      isDrawerOpen: false,
      selectedTask: {
        id: null,
        title: '',
        description: '',
        projectId: null,
        projectName: '',
        projectCode: '',
        assigneeName: '',
        assigneeId: '',
        stage: 'todo',
        priority: 2,
        progress: 0,
        startDate: '',
        deadline: '',
        dependsOnId: '',
        dependsOnTitle: '',
        estimatedHours: 0,
        spentHours: 0,
      },

      // Drag / Resize State
      isDragging: false,
      hasMoved: false,
      dragType: null, // 'move', 'resize-left', 'resize-right'
      draggedTask: null,
      startX: 0,
      currentX: 0,
      startLeftPercent: 0,
      startWidthPercent: 0,
      previewStartDate: '',
      previewDeadline: '',
      previewDaysDelta: 0,

      // Dependency lines data
      dependencyLines: [],

      init() {
        this.$nextTick(() => {
          this.calculateDependencies()
          window.addEventListener('resize', () => this.calculateDependencies())
          const scrollContainer = this.$refs.ganttScrollContainer
          if (scrollContainer) {
            scrollContainer.addEventListener('scroll', () => this.calculateDependencies())
          }
        })
      },

      // Select Task & Open Level 3 Task Detail Drawer
      selectTask(task) {
        if (!task || !task.id) return
        this.selectedTaskId = task.id
        this.selectedTask = {
          id: task.id,
          title: task.title ?? '',
          description: task.description ?? '',
          projectId: task.projectId ?? null,
          projectName: task.projectName ?? '',
          projectCode: task.projectCode ?? '',
          assigneeName: task.assigneeName ?? '',
          assigneeId: task.assigneeId != null ? String(task.assigneeId) : '',
          stage: task.stage ?? 'todo',
          priority: task.priority ?? 2,
          progress: Number(task.progress ?? 0),
          startDate: task.startDate ?? '',
          deadline: task.deadline ?? '',
          dependsOnId: task.dependsOnId ? String(task.dependsOnId) : '',
          dependsOnTitle: task.dependsOnTitle ?? '',
          estimatedHours: Number(task.estimatedHours ?? 0),
          spentHours: Number(task.spentHours ?? 0),
        }
        this.isDrawerOpen = true
      },

      closeDrawer() {
        this.isDrawerOpen = false
        this.selectedTaskId = null
      },

      togglePhase(phaseId) {
        this.collapsedPhases[phaseId] = !this.collapsedPhases[phaseId]
        this.$nextTick(() => this.calculateDependencies())
      },

      isPhaseCollapsed(phaseId) {
        return !!this.collapsedPhases[phaseId]
      },

      setViewMode(mode) {
        this.viewMode = mode
        if (mode === 'gun') {
          this.zoomLevel = 150
          this.columnWidth = 60
        } else if (mode === 'hafta') {
          this.zoomLevel = 100
          this.columnWidth = 40
        } else if (mode === 'ay') {
          this.zoomLevel = 70
          this.columnWidth = 28
        }
        this.applyZoom()
      },

      applyZoom() {
        this.columnWidth = Math.max(24, Math.min(96, Math.round(40 * (this.zoomLevel / 100))))
        this.$nextTick(() => {
          this.calculateDependencies()
        })
      },

      zoomIn() {
        this.zoomLevel = Math.min(200, this.zoomLevel + 15)
        this.applyZoom()
      },

      zoomOut() {
        this.zoomLevel = Math.max(50, this.zoomLevel - 15)
        this.applyZoom()
      },

      toggleFullscreen() {
        this.isFullscreen = !this.isFullscreen
        this.$nextTick(() => {
          this.calculateDependencies()
          if (this.isFullscreen) {
            window.Atlas.toast.info(__('Tam ekran moduna geçildi. (Çıkış: ESC)'))
          }
        })
      },

      // Scroll to Today column or center
      scrollToToday() {
        const todayEl = this.$el.querySelector('[data-today-col="true"]')
        if (todayEl) {
          todayEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
          window.Atlas.toast.info(__('Bugünün tarihine odaklanıldı.'))
        } else {
          const container = this.$refs.ganttScrollContainer
          if (container) {
            container.scrollTo({
              left:
                container.scrollWidth * (this.todayLeftPercent / 100) - container.clientWidth / 2,
              behavior: 'smooth',
            })
            window.Atlas.toast.info(__('Bugün çizgisine odaklanıldı.'))
          }
        }
      },

      shiftTime(direction) {
        const container = this.$refs.ganttScrollContainer
        if (container) {
          const scrollAmount = direction * 280
          container.scrollBy({ left: scrollAmount, behavior: 'smooth' })
        }
      },

      // Start Dragging Task Bar (Move or Resize) with click distinction
      startDrag(e, task, type = 'move') {
        if (!task) return

        // Do not prevent default completely if we want to allow clicks, but prevent text selection
        if (e.type === 'touchstart') {
          // Touch interaction
        } else {
          e.preventDefault()
        }

        this.hasMoved = false
        this.isDragging = false
        this.dragType = type
        this.draggedTask = task
        this.startX = e.clientX || (e.touches ? e.touches[0].clientX : 0)
        this.currentX = this.startX
        this.startLeftPercent = task.leftPercent
        this.startWidthPercent = task.widthPercent
        this.previewStartDate = task.startDate
        this.previewDeadline = task.deadline
        this.previewDaysDelta = 0

        const onMouseMove = (moveEvent) => {
          const clientX =
            moveEvent.clientX || (moveEvent.touches ? moveEvent.touches[0].clientX : 0)
          const diffX = Math.abs(clientX - this.startX)

          // Threshold of 5px to distinguish between click vs drag
          if (!this.hasMoved && diffX > 4) {
            this.hasMoved = true
            this.isDragging = true
          }

          if (!this.isDragging) return
          this.currentX = clientX

          const timelineGridEl = this.$refs.timelineGrid
          if (!timelineGridEl) return
          const gridWidth = timelineGridEl.getBoundingClientRect().width
          const deltaX = clientX - this.startX
          const deltaPercent = (deltaX / gridWidth) * 100
          const deltaDays = Math.round((deltaPercent / 100) * this.totalDays)
          this.previewDaysDelta = deltaDays

          if (this.dragType === 'move') {
            let newLeft = Math.max(
              0,
              Math.min(100 - task.widthPercent, this.startLeftPercent + deltaPercent)
            )
            task.leftPercent = newLeft
            this.computePreviewDates(task, deltaDays, 'move')
          } else if (this.dragType === 'resize-left') {
            let newLeft = Math.max(
              0,
              Math.min(
                this.startLeftPercent + this.startWidthPercent - 2,
                this.startLeftPercent + deltaPercent
              )
            )
            let newWidth = Math.max(2, this.startWidthPercent - (newLeft - this.startLeftPercent))
            task.leftPercent = newLeft
            task.widthPercent = newWidth
            this.computePreviewDates(task, deltaDays, 'resize-left')
          } else if (this.dragType === 'resize-right') {
            let newWidth = Math.max(
              2,
              Math.min(100 - task.leftPercent, this.startWidthPercent + deltaPercent)
            )
            task.widthPercent = newWidth
            this.computePreviewDates(task, deltaDays, 'resize-right')
          }

          this.calculateDependencies()
        }

        const onMouseUp = async () => {
          window.removeEventListener('mousemove', onMouseMove)
          window.removeEventListener('mouseup', onMouseUp)
          window.removeEventListener('touchmove', onMouseMove)
          window.removeEventListener('touchend', onMouseUp)

          if (this.hasMoved && this.isDragging) {
            // It was a real drag event -> save updated dates
            this.isDragging = false
            await this.saveTaskDates(this.draggedTask)
          } else {
            // It was a normal click! -> Open Task Detail Drawer
            this.selectTask(this.draggedTask)
          }

          this.draggedTask = null
          this.dragType = null
          this.hasMoved = false
          this.isDragging = false
        }

        window.addEventListener('mousemove', onMouseMove)
        window.addEventListener('mouseup', onMouseUp)
        window.addEventListener('touchmove', onMouseMove)
        window.addEventListener('touchend', onMouseUp)
      },

      computePreviewDates(task, deltaDays, type) {
        if (!this.minDateStr) return
        const baseMin = new Date(this.minDateStr)

        // Calculate approximate day from left percent
        const startDayOffset = Math.round((task.leftPercent / 100) * this.totalDays)
        const durationDays = Math.max(1, Math.round((task.widthPercent / 100) * this.totalDays))

        const newStart = new Date(baseMin)
        newStart.setDate(newStart.getDate() + startDayOffset)

        const newEnd = new Date(newStart)
        newEnd.setDate(newEnd.getDate() + durationDays - 1)

        this.previewStartDate = newStart.toISOString().split('T')[0]
        this.previewDeadline = newEnd.toISOString().split('T')[0]
      },

      async saveTaskDates(task) {
        if (!task) return

        // Commit preview dates to task
        if (this.previewStartDate) task.startDate = this.previewStartDate
        if (this.previewDeadline) task.deadline = this.previewDeadline

        if (!this.saveUrl) return
        const csrf = getCsrfToken()
        try {
          const response = await fetch(this.saveUrl.replace(':id', encodeURIComponent(task.id)), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Accept': 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
              'X-CSRF-TOKEN': csrf,
            },
            body: JSON.stringify({
              start_date: task.startDate,
              deadline: task.deadline,
              progress: task.progress,
              stage: task.stage,
              depends_on_task_id: task.dependsOnId,
              _csrf: csrf,
            }),
          })

          const data = await response.json().catch(() => ({}))
          if (response.ok && data.success !== false) {
            window.Atlas.toast.success(__('"{title}" zaman planı kaydedildi.', { title: task.title }))
          } else {
            throw new Error(data.message || __('Güncelleme başarısız'))
          }
        } catch (err) {
          window.Atlas.toast.error(err.message || __('Zaman planı güncellenirken hata oluştu.'))
        }

        this.calculateDependencies()
      },

      // Calculate Stepped Orthogonal SVG dependency paths (┌───┘)
      calculateDependencies() {
        const lines = []
        const containerEl = this.$refs.ganttScrollContainer
        if (!containerEl) return

        const containerRect = cssRect(containerEl)

        this.tasks.forEach((t) => {
          if (!t.dependsOnId) return
          const fromBar = document.getElementById(`gantt-bar-${t.dependsOnId}`)
          const toBar = document.getElementById(`gantt-bar-${t.id}`)

          if (fromBar && toBar) {
            const fromRect = cssRect(fromBar)
            const toRect = cssRect(toBar)

            // Relative coords inside container
            const scrollLeft = containerEl.scrollLeft
            const scrollTop = containerEl.scrollTop

            const x1 = fromRect.right - containerRect.left + scrollLeft
            const y1 = fromRect.top + fromRect.height / 2 - containerRect.top + scrollTop

            const x2 = toRect.left - containerRect.left + scrollLeft
            const y2 = toRect.top + toRect.height / 2 - containerRect.top + scrollTop

            const isConflict = x1 > x2

            // Clean Stepped Orthogonal Path: ┌───┘
            let path = ''
            if (x2 > x1 + 10) {
              const midX = x1 + Math.max(12, (x2 - x1) / 2)
              path = `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`
            } else {
              // Loop around if predecessor is ahead
              const loopX = x1 + 16
              const midY = (y1 + y2) / 2
              path = `M ${x1} ${y1} L ${loopX} ${y1} L ${loopX} ${midY} L ${x2 - 14} ${midY} L ${x2 - 14} ${y2} L ${x2} ${y2}`
            }

            lines.push({
              id: `${t.dependsOnId}-${t.id}`,
              path,
              isConflict,
              fromTitle: t.dependsOnTitle || __('Öncel Görev'),
              toTitle: t.title,
            })
          }
        })

        this.dependencyLines = lines
      },
    }
  })
}
