import '@hotwired/turbo'
import Alpine from 'alpinejs'
import Sortable from 'sortablejs'

window.Alpine = Alpine
window.Sortable = Sortable

// ─── CSRF Token Helper ───────────────────────────────────────────────────────
function getCsrfToken() {
  const meta = document.querySelector('meta[name="csrf-token"]')
  if (meta && meta.content) return meta.content
  const input = document.querySelector('input[name="_csrf"]')
  return input ? input.value : ''
}

// ─── Global UI Store ────────────────────────────────────────────────────────
Alpine.store('ui', {
  isCollapsed: localStorage.getItem('atlas_sidebar_collapsed') === 'true',
  isDark: localStorage.getItem('atlas_theme') === 'dark',
  noMotion: localStorage.getItem('atlas_no_motion') === 'true',
  isMobileOpen: false,
  isMobileSearchOpen: false,
  isAppDrawerOpen: false,
  navMode: localStorage.getItem('atlas_nav_mode') || 'scoped',
  favorites: (() => {
    try {
      return JSON.parse(localStorage.getItem('atlas_favorites') || '[]')
    } catch (_) {
      return []
    }
  })(),
  recents: (() => {
    try {
      return JSON.parse(localStorage.getItem('atlas_recents') || '[]')
    } catch (_) {
      return []
    }
  })(),
  isFavorite(route) {
    return this.favorites.some((f) => f.route === route)
  },
  toggleFavorite(route, name) {
    if (!route) return
    if (this.isFavorite(route)) {
      this.favorites = this.favorites.filter((f) => f.route !== route)
    } else {
      this.favorites = [{ route, name: name || route }, ...this.favorites].slice(0, 8)
    }
    try {
      localStorage.setItem('atlas_favorites', JSON.stringify(this.favorites))
    } catch (_) {}
  },
  recordVisit(route, name) {
    if (!route || route === '/' || route === '/login') return
    const cleanName = (name || route).replace(/\s*[—–-]\s*Atlas ERP\s*$/i, '').trim()
    this.recents = [
      { route, name: cleanName || route },
      ...this.recents.filter((r) => r.route !== route),
    ].slice(0, 5)
    try {
      localStorage.setItem('atlas_recents', JSON.stringify(this.recents))
    } catch (_) {}
  },
  toggleNoMotion() {
    this.noMotion = !this.noMotion
    if (this.noMotion) {
      document.documentElement.classList.add('no-motion')
      try {
        localStorage.setItem('atlas_no_motion', 'true')
      } catch (_) {}
    } else {
      document.documentElement.classList.remove('no-motion')
      try {
        localStorage.setItem('atlas_no_motion', 'false')
      } catch (_) {}
    }
  },
  toggleTheme() {
    this.isDark = !this.isDark
    if (this.isDark) {
      document.documentElement.classList.add('dark')
      try {
        localStorage.setItem('atlas_theme', 'dark')
      } catch (_) {}
    } else {
      document.documentElement.classList.remove('dark')
      try {
        localStorage.setItem('atlas_theme', 'light')
      } catch (_) {}
    }
  },
  toggleSidebar() {
    this.isCollapsed = !this.isCollapsed
    if (this.isCollapsed) {
      document.documentElement.classList.add('sidebar-collapsed')
      try {
        localStorage.setItem('atlas_sidebar_collapsed', 'true')
      } catch (_) {}
    } else {
      document.documentElement.classList.remove('sidebar-collapsed')
      try {
        localStorage.setItem('atlas_sidebar_collapsed', 'false')
      } catch (_) {}
    }
  },
  expandSidebar() {
    this.isCollapsed = false
    document.documentElement.classList.remove('sidebar-collapsed')
    try {
      localStorage.setItem('atlas_sidebar_collapsed', 'false')
    } catch (_) {}
  },
  collapseSidebar() {
    this.isCollapsed = true
    document.documentElement.classList.add('sidebar-collapsed')
    try {
      localStorage.setItem('atlas_sidebar_collapsed', 'true')
    } catch (_) {}
  },
  toggleAppDrawer() {
    this.isAppDrawerOpen = !this.isAppDrawerOpen
  },
  setNavMode(mode) {
    this.navMode = mode
    try {
      localStorage.setItem('atlas_nav_mode', mode)
    } catch (_) {}
  },
})

// ─── Toast Notification Store (+ Notification Center History) ───────────────
Alpine.store('toasts', {
  items: [],
  history: [],
  unreadCount: 0,
  add({ type = 'info', title = '', message = '', duration = 4500 }) {
    const id = Date.now() + Math.random().toString(36).substring(2, 9)
    const time = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
    const toast = { id, type, title, message, duration, time }
    this.items.push(toast)
    this.history = [toast, ...this.history].slice(0, 15)
    this.unreadCount++

    if (duration > 0) {
      setTimeout(() => {
        this.remove(id)
      }, duration)
    }
  },
  markAllRead() {
    this.unreadCount = 0
  },
  clearHistory() {
    this.history = []
    this.unreadCount = 0
  },
  remove(id) {
    this.items = this.items.filter((t) => t.id !== id)
  },
  clear() {
    this.items = []
  },
})

// Global JS Helper: window.Atlas.toast
window.Atlas = window.Atlas || {}
window.Atlas.toast = {
  show: (message, opts = {}) => Alpine.store('toasts').add({ message, ...opts }),
  success: (message, title = 'İşlem Başarılı', opts = {}) =>
    Alpine.store('toasts').add({ type: 'success', title, message, ...opts }),
  error: (message, title = 'Hata Oluştu', opts = {}) =>
    Alpine.store('toasts').add({ type: 'error', title, message, ...opts }),
  warning: (message, title = 'Dikkat', opts = {}) =>
    Alpine.store('toasts').add({ type: 'warning', title, message, ...opts }),
  info: (message, title = 'Bilgilendirme', opts = {}) =>
    Alpine.store('toasts').add({ type: 'info', title, message, ...opts }),
}

// Global Event listener for custom event dispatching
window.addEventListener('atlas:toast', (e) => {
  if (e.detail) {
    Alpine.store('toasts').add(e.detail)
  }
})

// ─── Topbar Dynamic Dropdown Search Component ─────────────────────────────
Alpine.data('topbarSearch', function () {
  return {
    query: '',
    isOpen: false,
    selectedIndex: -1,

    get allItems() {
      try {
        const el = document.getElementById('atlas-menus')
        return JSON.parse(el ? el.textContent : '[]')
      } catch {
        return []
      }
    },

    get filtered() {
      const q = this.query.toLowerCase().trim()
      if (!q) {
        return this.allItems
      }
      return this.allItems.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          (item.parent && item.parent.toLowerCase().includes(q)) ||
          (item.route && item.route.toLowerCase().includes(q))
      )
    },

    open() {
      this.isOpen = true
    },

    close() {
      this.isOpen = false
      this.selectedIndex = -1
    },

    navigate(route) {
      if (!route) return
      this.close()
      this.query = ''
      window.Turbo.visit(route)
    },

    handleKeydown(e) {
      if (!this.isOpen) {
        if (e.key === 'ArrowDown') {
          this.open()
        }
        return
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault()
        this.selectedIndex = Math.min(this.selectedIndex + 1, this.filtered.length - 1)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        this.selectedIndex = Math.max(this.selectedIndex - 1, -1)
      } else if (e.key === 'Enter' && this.selectedIndex >= 0) {
        e.preventDefault()
        this.navigate(this.filtered[this.selectedIndex]?.route)
      } else if (e.key === 'Escape') {
        this.close()
      }
    },
  }
})

// ─── Reusable Modular Kanban Board Component (SortableJS + Drag & Drop) ───
Alpine.data('kanbanBoard', function (options = {}) {
  return {
    sortables: [],
    config: {
      group: 'atlas-kanban',
      updateUrlTemplate: '',
      ...options,
    },

    init() {
      this.$nextTick(() => {
        this.initSortable()
      })
    },

    initSortable() {
      this.destroySortable()
      const columnEls = this.$el.querySelectorAll('[data-kanban-column]')

      columnEls.forEach((col) => {
        const sortable = new Sortable(col, {
          group: this.config.group || 'atlas-kanban',
          animation: 200,
          ghostClass: 'kanban-ghost',
          chosenClass: 'kanban-chosen',
          dragClass: 'kanban-drag',
          fallbackOnBody: true,
          swapThreshold: 0.65,
          emptyInsertThreshold: 15,
          handle: '[data-kanban-card], .atlas-card',
          onEnd: async (evt) => {
            const itemEl = evt.item
            const fromCol = evt.from
            const toCol = evt.to
            const fromStage = fromCol.dataset.stage || fromCol.dataset.kanbanColumn
            const toStage = toCol.dataset.stage || toCol.dataset.kanbanColumn
            const itemId = itemEl.dataset.id

            if (!toStage || !itemId || (fromStage === toStage && evt.oldIndex === evt.newIndex)) {
              this.updateColumnCounts()
              return
            }

            // Optimistic UI updates
            this.updateColumnCounts()
            this.updateCardAppearance(itemEl, toStage, fromStage)
            this.recalculateCrmTotals()

            // Prepare URL and CSRF Token
            const csrf = getCsrfToken()
            let endpoint = (
              this.config.updateUrlTemplate ||
              itemEl.dataset.updateUrl ||
              ''
            ).replace(':id', itemId)

            if (!endpoint) {
              endpoint = itemEl.dataset.actionUrl || ''
            }

            if (!endpoint) {
              window.Atlas.toast.warning('İşlem rotası tanımlanmamış.')
              return
            }

            try {
              const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Accept': 'application/json',
                  'X-Requested-With': 'XMLHttpRequest',
                  'X-CSRF-TOKEN': csrf,
                },
                body: JSON.stringify({
                  stage: toStage,
                  _csrf: csrf,
                }),
              })

              const data = await response.json().catch(() => ({}))

              if (response.ok && data.success !== false) {
                itemEl.dataset.stage = toStage
                window.Atlas.toast.success(data.message || 'Aşama başarıyla güncellendi.')
              } else {
                throw new Error(data.message || 'Aşama güncellenemedi.')
              }
            } catch (err) {
              window.Atlas.toast.error(err.message || 'Bağlantı hatası: Aşama güncellenemedi.')

              // Rollback card to original position
              if (fromCol && itemEl) {
                const targetSibling = fromCol.children[evt.oldIndex] || null
                fromCol.insertBefore(itemEl, targetSibling)
                this.updateColumnCounts()
                this.updateCardAppearance(itemEl, fromStage, toStage)
                this.recalculateCrmTotals()
              }
            }
          },
        })

        this.sortables.push(sortable)
      })

      this.updateColumnCounts()
    },

    updateColumnCounts() {
      const columnEls = this.$el.querySelectorAll('[data-kanban-column]')
      columnEls.forEach((col) => {
        const stage = col.dataset.stage || col.dataset.kanbanColumn
        const items = col.querySelectorAll('[data-id]')
        const badge = this.$el.querySelector(`[data-count-badge="${stage}"]`)
        if (badge) {
          badge.textContent = items.length
        }

        // Empty state container visibility
        const emptyState = col.querySelector('[data-empty-placeholder]')
        if (emptyState) {
          emptyState.style.display = items.length === 0 ? 'block' : 'none'
        }
      })
    },

    updateCardAppearance(itemEl, toStage, fromStage) {
      const titleEl = itemEl.querySelector('[data-kanban-title]')
      if (titleEl) {
        if (['done', 'hired', 'won', 'repaired'].includes(toStage)) {
          titleEl.classList.add('line-through', 'text-slate-400')
        } else {
          titleEl.classList.remove('line-through', 'text-slate-400')
        }
      }
    },

    recalculateCrmTotals() {
      const columnEls = this.$el.querySelectorAll('[data-kanban-column]')
      let totalExpected = 0
      let totalWon = 0
      let activeCount = 0
      let wonCount = 0

      columnEls.forEach((col) => {
        const stage = col.dataset.stage || col.dataset.kanbanColumn
        const items = col.querySelectorAll('[data-id]')
        let colTotal = 0

        items.forEach((item) => {
          const rev = parseFloat(item.dataset.revenue || '0') || 0
          colTotal += rev

          if (stage === 'won') {
            totalWon += rev
            wonCount++
          } else {
            totalExpected += rev
            activeCount++
          }
        })

        const colTotalBadge = this.$el.querySelector(`[data-col-total="${stage}"]`)
        if (colTotalBadge) {
          colTotalBadge.textContent = '₺' + colTotal.toLocaleString('tr-TR')
        }
      })

      // Update KPI stat cards if present on page
      const kpiExpected = document.querySelector('[data-kpi="totalExpectedRevenue"]')
      if (kpiExpected) {
        kpiExpected.textContent =
          '₺' + totalExpected.toLocaleString('tr-TR', { minimumFractionDigits: 2 })
      }
      const kpiWon = document.querySelector('[data-kpi="totalWonRevenue"]')
      if (kpiWon) {
        kpiWon.textContent = '₺' + totalWon.toLocaleString('tr-TR', { minimumFractionDigits: 2 })
      }
    },

    destroySortable() {
      this.sortables.forEach((s) => {
        try {
          s.destroy()
        } catch {
          // ignore
        }
      })
      this.sortables = []
    },

    destroy() {
      this.destroySortable()
    },
  }
})

// ─── Interactive Gantt Timeline Component (Drag, Resize, Selection & Level 3 Drawer) ──
Alpine.data('ganttTimeline', function (initialData = {}) {
  return {
    tasks: initialData.tasks || [],
    timelineDays: initialData.timelineDays || [],
    timelineWeeks: initialData.timelineWeeks || [],
    totalDays: initialData.totalDays || 30,
    minDateStr: initialData.minDateStr || '',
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
          window.Atlas.toast.info('Tam ekran moduna geçildi. (Çıkış: ESC)')
        }
      })
    },

    // Scroll to Today column or center
    scrollToToday() {
      const todayEl = this.$el.querySelector('[data-today-col="true"]')
      if (todayEl) {
        todayEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
        window.Atlas.toast.info('Bugünün tarihine odaklanıldı.')
      } else {
        const container = this.$refs.ganttScrollContainer
        if (container) {
          container.scrollTo({
            left: container.scrollWidth * (this.todayLeftPercent / 100) - container.clientWidth / 2,
            behavior: 'smooth',
          })
          window.Atlas.toast.info('Bugün çizgisine odaklanıldı.')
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
        const clientX = moveEvent.clientX || (moveEvent.touches ? moveEvent.touches[0].clientX : 0)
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

      const csrf = getCsrfToken()
      try {
        const response = await fetch(`/project/tasks/${task.id}/gantt`, {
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
          window.Atlas.toast.success(`"${task.title}" zaman planı kaydedildi.`)
        } else {
          throw new Error(data.message || 'Güncelleme başarısız')
        }
      } catch (err) {
        window.Atlas.toast.error(err.message || 'Zaman planı güncellenirken hata oluştu.')
      }

      this.calculateDependencies()
    },

    // Calculate Stepped Orthogonal SVG dependency paths (┌───┘)
    calculateDependencies() {
      const lines = []
      const containerEl = this.$refs.ganttScrollContainer
      if (!containerEl) return

      const containerRect = containerEl.getBoundingClientRect()

      this.tasks.forEach((t) => {
        if (!t.dependsOnId) return
        const fromBar = document.getElementById(`gantt-bar-${t.dependsOnId}`)
        const toBar = document.getElementById(`gantt-bar-${t.id}`)

        if (fromBar && toBar) {
          const fromRect = fromBar.getBoundingClientRect()
          const toRect = toBar.getBoundingClientRect()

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
            fromTitle: t.dependsOnTitle || 'Öncel Görev',
            toTitle: t.title,
          })
        }
      })

      this.dependencyLines = lines
    },
  }
})

// ─── Fluent 2 Wait UX Store (<1s silent, 1-3s spinner, >3s progress) ────────
Alpine.store('loading', {
  stage: 'idle', // 'idle' | 'spinner' | 'progress'
  message: 'Yükleniyor…',
  _spinnerTimer: null,
  _progressTimer: null,
  start(message = 'Sayfa yükleniyor…') {
    this.stop()
    this.message = message
    this._spinnerTimer = setTimeout(() => {
      this.stage = 'spinner'
    }, 1000)
    this._progressTimer = setTimeout(() => {
      this.stage = 'progress'
    }, 3000)
  },
  stop() {
    if (this._spinnerTimer) clearTimeout(this._spinnerTimer)
    if (this._progressTimer) clearTimeout(this._progressTimer)
    this._spinnerTimer = null
    this._progressTimer = null
    this.stage = 'idle'
  },
})

window.Atlas = window.Atlas || {}
window.Atlas.loading = {
  start: (message) => Alpine.store('loading').start(message),
  stop: () => Alpine.store('loading').stop(),
}

// ─── Turbo Drive Lifecycle Hooks ─────────────────────────────────────────────
document.addEventListener('turbo:visit', () => {
  Alpine.store('ui').isMobileOpen = false
  Alpine.store('loading').start('Sayfa yükleniyor…')
})

document.addEventListener('turbo:fetch-request-error', () => {
  Alpine.store('loading').stop()
})

document.addEventListener('turbo:load', () => {
  Alpine.store('loading').stop()
  // Keep dark mode, no-motion & sidebar state synced across Turbo visits
  try {
    const isDark = localStorage.getItem('atlas_theme') === 'dark'
    const isCollapsed = localStorage.getItem('atlas_sidebar_collapsed') === 'true'
    const noMotion = localStorage.getItem('atlas_no_motion') === 'true'
    document.documentElement.classList.toggle('dark', isDark)
    document.documentElement.classList.toggle('sidebar-collapsed', isCollapsed)
    document.documentElement.classList.toggle('no-motion', noMotion)
    if (Alpine.store('ui')) {
      Alpine.store('ui').isDark = isDark
      Alpine.store('ui').isCollapsed = isCollapsed
      Alpine.store('ui').noMotion = noMotion
      Alpine.store('ui').recordVisit(window.location.pathname, document.title)
    }
  } catch (_) {}
})

// ─── Global POST Form Double-Submit Loading Guard + Wait UX ─────────────────
document.addEventListener('submit', (event) => {
  const form = event.target
  if (!(form instanceof HTMLFormElement)) return
  if (form.method.toUpperCase() !== 'POST') return
  if (event.defaultPrevented) return

  Alpine.store('loading').start('Değişiklikler kaydediliyor…')

  const submitBtn =
    (event.submitter instanceof HTMLButtonElement && event.submitter) ||
    form.querySelector('button[type="submit"]')
  if (!submitBtn || submitBtn.disabled) return

  submitBtn.dataset.originalOpacity = submitBtn.style.opacity || ''
  submitBtn.style.opacity = '0.7'
  submitBtn.style.pointerEvents = 'none'
  setTimeout(() => {
    submitBtn.style.opacity = submitBtn.dataset.originalOpacity || ''
    submitBtn.style.pointerEvents = ''
    Alpine.store('loading').stop()
  }, 6000)
})

Alpine.start()
