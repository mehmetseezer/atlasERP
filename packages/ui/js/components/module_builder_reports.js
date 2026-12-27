/**
 * Module builder düzenleyicisinin rapor ve dışa aktarma bölümü; axModuleBuilder'a katılır. Raporun tarih, süzgeç,
 * gruplama ve toplam seçimleri alanlara anahtarla bağlanır ("field:<anahtar>", "total:<anahtar>", "name:<ad>"):
 * alan adı değişince bağ kopmaz, silinen alan tanıma yazılmaz.
 */
import { __ } from '../lib/i18n.js'
let counter = 0
const key = () => `r${++counter}`
const CODED = ['select', 'relation', 'bool']
const NUMERIC = ['int', 'decimal', 'money']

export const reportState = () => ({ hasExport: false, exportExisting: false, reports: [], reportsExisting: false })

export const reportMethods = {
  /** Bölümde sunulan alanlar; aynı ayrım packages/cli/src/reports.ts `reportFields` içindedir. */
  reportChoices(part) {
    const of = (types) => this.fields.filter((f) => f.name && types.includes(f.type) && this.isOpen(f)).map((f) => ({ value: `field:${f.key}`, name: f.name.trim(), label: f.label || f.name }))
    const status = this.hasMachine ? [{ value: 'name:status', name: 'status', label: __('Durum') }] : []
    if (part === 'date') return [...of(['date']), { value: 'name:createdAt', name: 'createdAt', label: __('Açılış tarihi') }]
    if (part === 'filters') return [...status, ...of(CODED)]
    if (part === 'groups') return [...status, ...of(CODED), ...of(['text']), { value: 'name:month', name: 'month', label: __('Ay') }]
    const lines = this.hasLines ? this.totalChoices.filter((c) => this.totals[c.key]) : []
    return [
      ...lines.map((c) => ({ value: `total:${c.key}`, name: this.totalName(c.key), label: this.totals[c.key].label || c.label })),
      ...of(NUMERIC),
      ...this.measures.filter((m) => m.name.trim()).map((m) => ({ value: `measure:${m.key}`, name: m.name.trim(), label: m.label || m.name })),
    ]
  },
  addReport() {
    const text = new Set(this.fields.filter((f) => f.type === 'text').map((f) => `field:${f.key}`))
    const all = (part) => this.reportChoices(part).map((x) => x.value).filter((v) => !text.has(v))
    const label = this.reports.length ? '' : `${this.head.label || __('Kayıt')} raporu`
    this.reports.push({
      key: key(),
      existing: false,
      auto: !label,
      id: label ? 'summary' : '',
      label,
      date: this.reportChoices('date')[0].value,
      filters: all('filters'),
      groups: all('groups'),
      totals: all('totals'),
      states: [],
    })
    this.hasExport = true
  },
  canRemoveReport() {
    return !this.reportsExisting || this.reports.length > 1
  },
  loadReports(d) {
    const keys = (part, names) =>
      names.map((n) => this.reportChoices(part).find((x) => x.name === n)?.value).filter(Boolean)
    this.reports = (d.reports || []).map((r) => ({
      key: key(),
      existing: true,
      auto: false,
      id: r.id,
      label: r.label || '',
      date: keys('date', [r.date || 'createdAt'])[0] || '',
      filters: keys('filters', r.filters || this.reportChoices('filters').map((x) => x.name)),
      groups: keys('groups', r.groups || []),
      totals: keys('totals', r.totals || this.reportChoices('totals').map((x) => x.name)),
      states: this.stateKeys(r.states),
    }))
    this.reportsExisting = this.reports.length > 0
    this.hasExport = this.exportExisting = Boolean(d.export) || this.reportsExisting
  },
  reportsPayload() {
    const names = (part, values) => {
      const choices = this.reportChoices(part)
      return values.map((v) => choices.find((x) => x.value === v)?.name).filter(Boolean)
    }
    return {
      ...(this.hasExport || this.reports.length ? { export: true } : {}),
      ...(this.reports.length
        ? {
            reports: this.reports.map((r) => ({
              id: r.id.trim(),
              ...(r.label.trim() ? { label: r.label.trim() } : {}),
              // Seçili tarih alanı silinmişse açılış tarihine dönülür.
              date: names('date', [r.date])[0] || 'createdAt',
              filters: names('filters', r.filters),
              groups: names('groups', r.groups),
              totals: names('totals', r.totals),
              ...this.stateIds(r.states),
            })),
          }
        : {}),
    }
  },
}
