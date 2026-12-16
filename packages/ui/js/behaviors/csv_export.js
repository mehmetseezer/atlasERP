/**
 * window.atlasExportGanttCsv / window.atlasExportKanbanCsv — client-side CSV export of rendered boards.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */

export function installCsvExport() {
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
    const csv =
      '\uFEFF' +
      rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n')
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
    const csv =
      '\uFEFF' +
      rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${filename || 'kanban-panosu'}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }
}
