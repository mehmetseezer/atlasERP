/** Modül Oluşturucu · tanımı metin (JSON) olarak düzenleme: ekrandaki tasarımın tamamı okunur, değiştirilir, indirilir. */
import { __ } from '../lib/i18n.js'
export const sourceState = () => ({ saved: null, source: '', sourceError: '' })

export const sourceMethods = {
  openSource() {
    this.source = JSON.stringify(this.payload(), null, 2)
    this.sourceError = ''
    this.view = 'source'
  },
  applySource() {
    try {
      const d = JSON.parse(this.source)
      if (!Array.isArray(d?.fields)) throw new Error(__('"fields" listesi gerekli'))
      this.load(d)
    } catch (error) {
      this.sourceError = __('Tanım uygulanamadı: {message}', { message: error.message })
      return
    }
    this.markUnsaved()
    this.sourceError = ''
    this.view = 'design'
  },
  /** Metinden gelen parçalardan yalnızca dosyada olanlar kayıtlıdır; yenilerin adı ve türü değiştirilebilir. */
  markUnsaved() {
    if (!this.saved) {
      this.markNew()
      return
    }
    const known = (list, name) => new Set((list || []).map((x) => x[name]))
    const mark = (rows, names, name) => {
      for (const row of rows) if (!names.has(row[name])) Object.assign(row, { existing: false }, 'stored' in row ? { stored: '' } : {})
    }
    mark(this.fields, known(this.saved.fields, 'name'), 'name')
    mark(this.lineFields, known(this.saved.lines?.fields, 'name'), 'name')
    mark(this.states, known(this.saved.states, 'id'), 'id')
    mark(this.transitions, known(this.saved.transitions, 'id'), 'id')
    for (const f of this.fields) mark(f.options, known(this.saved.fields.find((x) => x.name === f.name)?.options, 'value'), 'value')
    // Kaydın kimliği metinden değişmez.
    for (const name of ['name', 'plural']) if (this.saved[name]) this.head[name] = this.saved[name]
    this.linesExisting = Boolean(this.saved.lines)
    this.machineExisting = Boolean(this.saved.states?.length)
  },
  downloadSource() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([this.source], { type: 'application/json' }))
    link.download = `${this.head.name.trim() || 'tanim'}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 0)
  },
}
