import '@hotwired/turbo'
import Alpine from 'alpinejs'
import Sortable from 'sortablejs'
import { initFluentConfirmDialog } from './modules/confirm_dialog.js'
import { initFluentRecordForms } from './modules/record_form.js'
import { initWorkspaceTabs } from './modules/workspace_tabs.js'

window.Alpine = Alpine
window.Sortable = Sortable
window.AtlasIcon = {
  resolve(icon, fallback = 'ti ti-apps') {
    const raw = String(icon || '').trim()
    if (!raw) return { kind: 'tabler', className: fallback }
    if (raw.startsWith('svg:')) {
      const slug = raw.slice(4).trim()
      if (/^[a-z0-9_-]+$/i.test(slug)) {
        return { kind: 'svg', src: `/addon-assets/${slug}/icon.svg` }
      }
    }
    if (raw.startsWith('addon:')) {
      const rest = raw.slice(6).trim()
      const [slug, ...parts] = rest.split('/')
      const file = parts.join('/')
      if (slug && file && /^[a-z0-9_-]+$/i.test(slug) && !file.includes('..')) {
        return { kind: file.toLowerCase().endsWith('.svg') ? 'svg' : 'image', src: `/addon-assets/${slug}/${file}` }
      }
    }
    if (raw.startsWith('img:')) {
      const p = raw.slice(4).trim()
      if ((p.startsWith('/') || p.startsWith('http://') || p.startsWith('https://')) && !p.includes('..')) {
        return { kind: 'image', src: p }
      }
    }
    if ((raw.startsWith('/') || raw.startsWith('http://') || raw.startsWith('https://')) && !raw.includes('..')) {
      return { kind: raw.toLowerCase().endsWith('.svg') ? 'svg' : 'image', src: raw }
    }
    if (raw.startsWith('ti ')) {
      return { kind: 'tabler', className: raw }
    }
    return { kind: 'tabler', className: fallback }
  },
  isAsset(icon) {
    const r = this.resolve(icon)
    return r.kind === 'svg' || r.kind === 'image'
  },
  assetSrc(icon) {
    return this.resolve(icon).src || ''
  },
  tablerClass(icon, fallback = 'ti ti-apps') {
    return this.resolve(icon, fallback).className || fallback
  },
}
window.atlasExportGanttCsv = function (containerId, filename) {
  const root = document.getElementById(containerId)
  if (!root) return
  const rows = [['Grup / Başlık', 'Alt Bilgi', 'İlerleme']]
  root.querySelectorAll('.crm-gantt-row').forEach((row) => {
    if (row.classList.contains('bg-[#f8fafc]')) return
    const left = row.querySelector('.crm-gantt-left')
    if (!left) return
    const titleEl = left.querySelector('a, .font-semibold, .truncate')
    const subEl = left.querySelector('.text-\\[11px\\]')
    const barEl = row.querySelector('.crm-gantt-bar')
    const title = titleEl ? titleEl.textContent.trim().replace(/\s+/g, ' ') : ''
    const sub = subEl ? subEl.textContent.trim().replace(/\s+/g, ' ') : ''
    const pct = barEl ? barEl.textContent.trim().replace(/\s+/g, ' ') : ''
    if (title) rows.push([title, sub, pct])
  })
  const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${filename || 'zaman-cizelgesi'}.csv`
  a.click()
  URL.revokeObjectURL(url)
}
window.atlasExportKanbanCsv = function (containerId, filename) {
  const root = document.getElementById(containerId)
  if (!root) return
  const rows = [['Aşama', 'Kayıt / Başlık', 'Detay']]
  root.querySelectorAll('.atlas-kanban-col, [data-stage-col]').forEach((col) => {
    const headerEl = col.querySelector('.font-semibold')
    const stageName = headerEl ? headerEl.textContent.trim().replace(/\s+/g, ' ') : ''
    col.querySelectorAll('a, .rounded-md').forEach((card) => {
      if (card.classList.contains('atlas-kanban-col')) return
      const titleEl = card.querySelector('.font-semibold')
      const title = titleEl ? titleEl.textContent.trim().replace(/\s+/g, ' ') : ''
      const detail = card.textContent.trim().replace(/\s+/g, ' ')
      if (title && title !== stageName) rows.push([stageName, title, detail])
    })
  })
  const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${filename || 'kanban-panosu'}.csv`
  a.click()
  URL.revokeObjectURL(url)
}
window.initAtlasKanbanDnd = function (boardEl, moveUrlTemplate, moveField) {
  if (!boardEl || !moveUrlTemplate || !window.Sortable) return
  if (boardEl.dataset.dndBound === 'true') return
  boardEl.dataset.dndBound = 'true'

  const lists = boardEl.querySelectorAll('.crm-kanban-list[data-stage-value]')
  const groupName = `atlas-kanban-${boardEl.id || Math.random().toString(36).slice(2, 7)}`
  const fmtTry = (v) =>
    new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency: 'TRY',
      maximumFractionDigits: 0,
    }).format(v || 0)

  const recalcColumn = (listEl) => {
    const col = listEl.closest('.crm-kanban-col')
    if (!col) return
    const cards = listEl.querySelectorAll('.crm-kanban-card')
    const countEl = col.querySelector('[data-col-count]')
    if (countEl) countEl.textContent = String(cards.length)
    const totalEl = col.querySelector('[data-col-total]')
    if (totalEl && totalEl.dataset.currency === 'true') {
      let sum = 0
      cards.forEach((c) => {
        sum += Number(c.dataset.amount || 0)
      })
      totalEl.textContent = fmtTry(sum)
    }
  }

  lists.forEach((listEl) => {
    window.Sortable.create(listEl, {
      group: groupName,
      animation: 160,
      ghostClass: 'opacity-40',
      chosenClass: 'ring-2',
      dragClass: 'shadow-lg',
      onEnd: async (evt) => {
        if (evt.from === evt.to) return
        const card = evt.item
        const itemId = card?.dataset?.itemId
        const newStage = evt.to?.dataset?.stageValue
        if (!itemId || !newStage) return

        recalcColumn(evt.from)
        recalcColumn(evt.to)

        const url = moveUrlTemplate.replace(':id', encodeURIComponent(itemId))
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'X-CSRF-TOKEN': getCsrfToken(),
            },
            body: JSON.stringify({ [moveField || 'status']: newStage, _csrf: getCsrfToken() }),
          })
          if (!res.ok) throw new Error('Move failed')
        } catch (err) {
          // Revert on error
          evt.from.appendChild(card)
          recalcColumn(evt.from)
          recalcColumn(evt.to)
          console.error('[Atlas Kanban DnD]', err)
        }
      },
    })
  })
}
initFluentConfirmDialog()
initWorkspaceTabs(Alpine)

// ─── CSRF Token Helper ───────────────────────────────────────────────────────
function getCsrfToken() {
  const meta = document.querySelector('meta[name="csrf-token"]')
  if (meta && meta.content) return meta.content
  const input = document.querySelector('input[name="_csrf"]')
  return input ? input.value : ''
}

// ─── User + Company Storage Scope Helper ────────────────────────────────────
function getAtlasUserScope() {
  const meta = document.querySelector('meta[name="atlas-user-scope"]')
  const raw = meta && meta.content ? meta.content.trim() : 'guest:default'
  return raw || 'guest:default'
}

function scopedKey(base) {
  return `${base}_${getAtlasUserScope()}`
}

function readScopedJson(base, fallback) {
  try {
    const raw = localStorage.getItem(scopedKey(base))
    const parsed = JSON.parse(raw || 'null')
    return Array.isArray(parsed) ? parsed : fallback
  } catch (_) {
    return fallback
  }
}

function writeScopedJson(base, value) {
  try {
    localStorage.setItem(scopedKey(base), JSON.stringify(value))
  } catch (_) {}
}

function resolveMenuMeta(route) {
  try {
    const el = document.getElementById('atlas-menus')
    if (el && el.textContent) {
      const items = JSON.parse(el.textContent)
      if (Array.isArray(items)) {
        const exact = items.find((i) => i.route === route)
        if (exact) {
          return {
            icon: exact.icon && exact.icon.startsWith('ti ') ? exact.icon : 'ti ti-file-description',
            module: exact.module || '',
            label: exact.name || '',
          }
        }
        const prefix = items.find(
          (i) => i.route && i.route !== '/' && route.startsWith(i.route + '/')
        )
        if (prefix) {
          return {
            icon: prefix.icon && prefix.icon.startsWith('ti ') ? prefix.icon : 'ti ti-file-description',
            module: prefix.module || '',
            label: '',
          }
        }
      }
    }
  } catch (_) {}
  if (route === '/') return { icon: 'ti ti-layout-dashboard', module: 'Genel Bakış', label: 'Kontrol Paneli' }
  return { icon: 'ti ti-file-description', module: '', label: '' }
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
  userScope: getAtlasUserScope(),
  currentPath: window.location.pathname,
  favorites: readScopedJson('atlas_favorites', []),
  recents: readScopedJson('atlas_recents', []),
  syncUserScope() {
    const nextScope = getAtlasUserScope()
    this.currentPath = window.location.pathname
    if (nextScope !== this.userScope) {
      this.userScope = nextScope
      this.favorites = readScopedJson('atlas_favorites', [])
      this.recents = readScopedJson('atlas_recents', [])
    }
  },
  isFavorite(route) {
    return this.favorites.some((f) => f.route === route)
  },
  toggleFavorite(route, name, icon, moduleName) {
    if (!route) return
    if (this.isFavorite(route)) {
      this.favorites = this.favorites.filter((f) => f.route !== route)
    } else {
      const meta = resolveMenuMeta(route)
      const cleanName = (name || route).replace(/\s*[—–-]\s*Atlas ERP\s*$/i, '').trim()
      this.favorites = [
        {
          route,
          name: cleanName || route,
          icon: icon && icon.startsWith('ti ') ? icon : meta.icon,
          module: moduleName || meta.module || '',
        },
        ...this.favorites,
      ].slice(0, 10)
    }
    writeScopedJson('atlas_favorites', this.favorites)
  },
  removeFavorite(route) {
    if (!route) return
    this.favorites = this.favorites.filter((f) => f.route !== route)
    writeScopedJson('atlas_favorites', this.favorites)
  },
  recordVisit(route, name) {
    if (!route || route === '/' || route === '/login' || route === '/signup') return
    const meta = resolveMenuMeta(route)
    const rawClean = (name || route).replace(/\s*[—–-]\s*Atlas ERP\s*$/i, '').trim()
    const displayName = meta.label || rawClean || route
    this.recents = [
      {
        route,
        name: displayName,
        icon: meta.icon,
        module: meta.module || '',
        visitedAt: Date.now(),
      },
      ...this.recents.filter((r) => r.route !== route),
    ].slice(0, 8)
    writeScopedJson('atlas_recents', this.recents)
  },
  removeRecent(route) {
    if (!route) return
    this.recents = this.recents.filter((r) => r.route !== route)
    writeScopedJson('atlas_recents', this.recents)
  },
  clearRecents() {
    this.recents = []
    writeScopedJson('atlas_recents', [])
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
  _lastKey: '',
  _lastAt: 0,
  add({ type = 'info', title = '', message = '', duration = 4500 }) {
    const key = `${type}|${title}|${message}`
    const now = Date.now()
    if (key === this._lastKey && now - this._lastAt < 2500) {
      return
    }
    this._lastKey = key
    this._lastAt = now
    const id = now + Math.random().toString(36).substring(2, 9)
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

// ─── Fluent 2 DataGrid Column Filter, Sort & Active Filter Chips Engine ───────
Alpine.data('fluentDataGrid', function (options = {}) {
  return {
    enabled: options.enabled !== false,
    columns: [],
    activeColIdx: null,
    isMenuOpen: false,
    popTop: 0,
    popLeft: 0,
    optionSearch: '',
    globalQuery: '',
    sortCol: null,
    sortDir: null, // 'asc' | 'desc' | null
    colTextFilters: {}, // { [colIdx]: string }
    colSelectedValues: {}, // { [colIdx]: string[] }
    totalRows: 0,
    visibleRows: 0,
    _allRows: [],
    _emptyFilterRow: null,

    init() {
      if (!this.enabled) return
      this.$nextTick(() => {
        this.setupGrid()
      })
    },

    parseNumeric(text) {
      const cleaned = String(text || '')
        .replace(/[₺$€£%\s]/g, '')
        .replace(/\b(adet|kg|gr|lt|m|cm|saat|gün|ay|yıl)\b/gi, '')
        .trim()
      if (!cleaned) return null
      // Handle Turkish format 1.250,50 or standard 1250.50
      const normalized =
        cleaned.includes(',') && cleaned.includes('.')
          ? cleaned.replace(/\./g, '').replace(',', '.')
          : cleaned.includes(',')
            ? cleaned.replace(',', '.')
            : cleaned
      if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null
      const num = Number.parseFloat(normalized)
      return Number.isFinite(num) ? num : null
    },

    getCellText(row, idx) {
      const cell = row.cells[idx]
      if (!cell) return ''
      return (cell.innerText || cell.textContent || '').replace(/\s+/g, ' ').trim()
    },

    setupGrid() {
      const table = this.$refs.tableEl
      if (!table) return
      const theadRow = table.querySelector('thead tr')
      const tbody = table.querySelector('tbody')
      if (!theadRow || !tbody) return

      const ths = Array.from(theadRow.children).filter((el) => el.tagName === 'TH')
      if (ths.length === 0) return

      const rawRows = Array.from(tbody.children).filter(
        (tr) => tr.tagName === 'TR' && !tr.querySelector('td[colspan]') && !tr.dataset.fluentEmpty
      )
      this._allRows = rawRows
      this.totalRows = rawRows.length
      this.visibleRows = rawRows.length

      const skipPattern = /^(işlem|işlemler|aksiyon|aksiyonlar|action|actions|seç|#)$/i

      this.columns = ths.map((th, idx) => {
        const label = (th.innerText || th.textContent || '').replace(/\s+/g, ' ').trim()
        const hasCheckbox = Boolean(th.querySelector('input[type="checkbox"]'))
        const disabled =
          th.hasAttribute('data-no-filter') || !label || hasCheckbox || skipPattern.test(label)

        // Collect value counts & detect numeric column
        const countMap = new Map()
        let numericHits = 0
        let nonEmptyHits = 0

        for (const row of rawRows) {
          const val = this.getCellText(row, idx)
          if (!val) continue
          nonEmptyHits++
          if (this.parseNumeric(val) !== null) numericHits++
          // Split multi-badge cells only if short tokens, otherwise keep full cell value
          countMap.set(val, (countMap.get(val) || 0) + 1)
        }

        const isNumeric = nonEmptyHits > 0 && numericHits / nonEmptyHits >= 0.65
        const uniqueValues = Array.from(countMap.entries())
          .map(([value, count]) => ({ value, count }))
          .sort((a, b) => {
            if (isNumeric) {
              return (this.parseNumeric(a.value) ?? 0) - (this.parseNumeric(b.value) ?? 0)
            }
            return a.value.localeCompare(b.value, 'tr')
          })
        const isCategorical =
          !isNumeric &&
          uniqueValues.length > 0 &&
          uniqueValues.length <= 8 &&
          uniqueValues.length < nonEmptyHits

        if (!disabled && rawRows.length > 0 && !th.dataset.fluentEnhanced) {
          th.dataset.fluentEnhanced = 'true'
          const alignClass = th.classList.contains('text-right')
            ? 'justify-end'
            : th.classList.contains('text-center')
              ? 'justify-center'
              : 'justify-start'

          const origHtml = th.innerHTML
          th.innerHTML = ''
          const btn = document.createElement('button')
          btn.type = 'button'
          btn.className = `fluent-th-btn inline-flex items-center gap-1.5 w-full ${alignClass} group cursor-pointer focus:outline-none`
          btn.setAttribute('aria-haspopup', 'dialog')
          btn.setAttribute('title', `${label} — Sırala ve filtrele`)
          btn.innerHTML = `<span class="truncate">${origHtml}</span><span class="fluent-th-icons inline-flex items-center gap-0.5 shrink-0"><i class="ti ti-chevron-down text-[11px] opacity-45 group-hover:opacity-100 transition-opacity"></i></span>`
          btn.addEventListener('click', (e) => {
            e.stopPropagation()
            this.openColumnMenu(idx, btn)
          })
          th.appendChild(btn)
        }

        return { idx, label, disabled, isNumeric, isCategorical, uniqueValues, th }
      })
    },

    get activeColumn() {
      if (this.activeColIdx === null) return null
      return this.columns[this.activeColIdx] || null
    },

    get filteredColumnOptions() {
      const col = this.activeColumn
      if (!col) return []
      const q = (this.optionSearch || '').toLowerCase().trim()
      if (q) {
        return col.uniqueValues.filter((opt) => opt.value.toLowerCase().includes(q)).slice(0, 30)
      }
      if (col.isCategorical) return col.uniqueValues
      const selected = this.colSelectedValues[col.idx] || []
      return selected.length ? col.uniqueValues.filter((opt) => selected.includes(opt.value)) : []
    },

    isColFiltered(idx) {
      const text = (this.colTextFilters[idx] || '').trim()
      const selected = this.colSelectedValues[idx] || []
      return Boolean(text || selected.length > 0)
    },

    isOptionSelected(colIdx, value) {
      return (this.colSelectedValues[colIdx] || []).includes(value)
    },

    toggleOption(colIdx, value) {
      const current = this.colSelectedValues[colIdx] || []
      if (current.includes(value)) {
        this.colSelectedValues = {
          ...this.colSelectedValues,
          [colIdx]: current.filter((v) => v !== value),
        }
      } else {
        this.colSelectedValues = {
          ...this.colSelectedValues,
          [colIdx]: [...current, value],
        }
      }
      this.applyFiltersAndSort()
    },

    setColTextFilter(colIdx, val) {
      this.colTextFilters = { ...this.colTextFilters, [colIdx]: val }
      this.applyFiltersAndSort()
    },

    setSort(colIdx, dir) {
      if (this.sortCol === colIdx && this.sortDir === dir) {
        this.sortCol = null
        this.sortDir = null
      } else {
        this.sortCol = colIdx
        this.sortDir = dir
      }
      this.applyFiltersAndSort()
    },

    clearColumn(colIdx) {
      const nextText = { ...this.colTextFilters }
      delete nextText[colIdx]
      this.colTextFilters = nextText

      const nextSel = { ...this.colSelectedValues }
      delete nextSel[colIdx]
      this.colSelectedValues = nextSel

      if (this.sortCol === colIdx) {
        this.sortCol = null
        this.sortDir = null
      }
      this.optionSearch = ''
      this.applyFiltersAndSort()
    },

    clearAllFilters() {
      this.colTextFilters = {}
      this.colSelectedValues = {}
      this.sortCol = null
      this.sortDir = null
      this.globalQuery = ''
      this.optionSearch = ''
      this.isMenuOpen = false
      this.applyFiltersAndSort()
    },

    get activeFilterChips() {
      const chips = []
      for (const col of this.columns) {
        if (col.disabled) continue
        const text = (this.colTextFilters[col.idx] || '').trim()
        const sel = this.colSelectedValues[col.idx] || []
        if (text) {
          chips.push({
            key: `txt_${col.idx}`,
            colIdx: col.idx,
            type: 'filter',
            label: `${col.label}: "${text}"`,
          })
        }
        if (sel.length > 0) {
          const summary = sel.length === 1 ? sel[0] : `${sel[0]} +${sel.length - 1}`
          chips.push({
            key: `sel_${col.idx}`,
            colIdx: col.idx,
            type: 'filter',
            label: `${col.label}: ${summary}`,
          })
        }
        if (this.sortCol === col.idx && this.sortDir) {
          chips.push({
            key: `sort_${col.idx}`,
            colIdx: col.idx,
            type: 'sort',
            label: `${col.label}: ${this.sortDir === 'asc' ? 'Artan ↑' : 'Azalan ↓'}`,
          })
        }
      }
      return chips
    },

    openColumnMenu(colIdx, triggerEl) {
      if (this.isMenuOpen && this.activeColIdx === colIdx) {
        this.isMenuOpen = false
        return
      }
      this.activeColIdx = colIdx
      this.optionSearch = ''
      const rect = triggerEl.getBoundingClientRect()
      const menuW = 272
      const menuH = 340
      const spaceBelow = window.innerHeight - rect.bottom
      this.popTop =
        spaceBelow < menuH && rect.top > menuH
          ? Math.max(12, rect.top - menuH - 6)
          : Math.max(12, Math.min(window.innerHeight - menuH - 12, rect.bottom + 6))
      this.popLeft = Math.max(12, Math.min(rect.left, window.innerWidth - menuW - 12))
      this.isMenuOpen = true
    },

    updateHeaderIndicators() {
      for (const col of this.columns) {
        if (col.disabled || !col.th) continue
        const btn = col.th.querySelector('.fluent-th-btn')
        const iconSlot = col.th.querySelector('.fluent-th-icons')
        if (!btn || !iconSlot) continue

        const filtered = this.isColFiltered(col.idx)
        const sorted = this.sortCol === col.idx && this.sortDir
        btn.classList.toggle('is-filtered', Boolean(filtered || sorted))

        let iconsHtml = ''
        if (sorted === 'asc') {
          iconsHtml += '<i class="ti ti-arrow-up text-[11px] text-[#0f6cbd]"></i>'
        } else if (sorted === 'desc') {
          iconsHtml += '<i class="ti ti-arrow-down text-[11px] text-[#0f6cbd]"></i>'
        }
        if (filtered) {
          iconsHtml += '<i class="ti ti-filter-filled text-[11px] text-[#0f6cbd]"></i>'
        } else {
          iconsHtml +=
            '<i class="ti ti-chevron-down text-[11px] opacity-45 group-hover:opacity-100 transition-opacity"></i>'
        }
        iconSlot.innerHTML = iconsHtml
      }
    },

    applyFiltersAndSort() {
      const table = this.$refs.tableEl
      if (!table) return
      const tbody = table.querySelector('tbody')
      if (!tbody) return

      const gq = (this.globalQuery || '').toLowerCase().trim()

      // 1. Filter rows
      const matched = []
      for (const row of this._allRows) {
        let ok = true
        if (gq) {
          const fullText = (row.innerText || row.textContent || '').toLowerCase()
          if (!fullText.includes(gq)) ok = false
        }
        if (ok) {
          for (const [colKey, txt] of Object.entries(this.colTextFilters)) {
            const q = (txt || '').toLowerCase().trim()
            if (!q) continue
            const cellVal = this.getCellText(row, Number(colKey)).toLowerCase()
            if (!cellVal.includes(q)) {
              ok = false
              break
            }
          }
        }
        if (ok) {
          for (const [colKey, selArr] of Object.entries(this.colSelectedValues)) {
            if (!selArr || selArr.length === 0) continue
            const cellVal = this.getCellText(row, Number(colKey))
            if (!selArr.includes(cellVal)) {
              ok = false
              break
            }
          }
        }
        row.style.display = ok ? '' : 'none'
        if (ok) matched.push(row)
      }

      // 2. Sort DOM rows (restore original order if sort cleared)
      const ordered = [...this._allRows]
      if (this.sortCol !== null && this.sortDir) {
        const col = this.columns[this.sortCol]
        const dir = this.sortDir === 'asc' ? 1 : -1
        ordered.sort((a, b) => {
          const va = this.getCellText(a, this.sortCol)
          const vb = this.getCellText(b, this.sortCol)
          if (col && col.isNumeric) {
            return ((this.parseNumeric(va) ?? 0) - (this.parseNumeric(vb) ?? 0)) * dir
          }
          return va.localeCompare(vb, 'tr') * dir
        })
      }
      for (const row of ordered) {
        tbody.appendChild(row)
      }

      this.visibleRows = matched.length

      // 3. Manage zero-match empty state row
      if (this._emptyFilterRow) {
        this._emptyFilterRow.remove()
        this._emptyFilterRow = null
      }
      if (this.totalRows > 0 && this.visibleRows === 0) {
        const tr = document.createElement('tr')
        tr.dataset.fluentEmpty = 'true'
        const td = document.createElement('td')
        td.colSpan = Math.max(1, this.columns.length)
        td.className = 'py-10 px-5 text-center text-xs text-[#616161]'
        td.innerHTML =
          '<i class="ti ti-filter-off text-2xl block mb-1.5 opacity-60"></i><span>Seçili filtrelere uygun kayıt bulunamadı.</span>'
        tr.appendChild(td)
        tbody.appendChild(tr)
        this._emptyFilterRow = tr
      }

      this.updateHeaderIndicators()
    },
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
  initFluentRecordForms()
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
      Alpine.store('ui').syncUserScope()
      Alpine.store('ui').recordVisit(window.location.pathname, document.title)
    }
    if (Alpine.store('workspaceTabs')) {
      Alpine.store('workspaceTabs').syncCurrent()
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
