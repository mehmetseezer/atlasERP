/**
 * Alpine.data('fluentDataGrid') — column filter, sort and active filter chips for table / data_table.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */

export function registerDataGrid(Alpine) {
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
}
