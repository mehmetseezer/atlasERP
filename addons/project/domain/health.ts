/**
 * Projenin sağlığı ve sıradaki işleri: hazırlıkta eksik kalan adımlar, yürürken dikkat isteyen konular, kapanıştan
 * önce sonuçlanacaklar. Yalnızca sayılara bakar; metin ve bağlantı sunum katmanındadır.
 */
export type SetupStep = 'team' | 'tasks' | 'budget' | 'billing'
export type SignalCode =
  | 'overdue'
  | 'tasks-late'
  | 'milestones-late'
  | 'budget-over'
  | 'budget-alert'
  | 'behind'
  | 'time-waiting'
  | 'ready-to-invoice'
  | 'rate-missing'
  | 'tasks-unassigned'
  | 'tasks-unplanned'
  | 'milestones-unplanned'
  | 'ready-to-close'
export type SignalTone = 'danger' | 'warning' | 'info'
export type HealthLevel = 'good' | 'risk' | 'critical'

export interface HealthFacts {
  readonly status: string
  readonly billingType: string
  readonly endDate: string | null
  readonly today: string
  readonly members: number
  readonly tasks: { readonly total: number; readonly done: number; readonly late: number; readonly unassigned: number; readonly unplanned: number }
  readonly progressPercent: number | null
  readonly elapsedPercent: number | null
  /** Süre ve tutar bütçesinden ileride olanın yüzdesi; bütçe yoksa null */
  readonly budgetPercent: number | null
  /** 0 ise uyarı yok */
  readonly alertPercent: number
  readonly waitingTime: number
  readonly lateMilestones: number
  /** Faturası kesilebilecek tutar var */
  readonly readyToInvoice: boolean
  /** Saat ücreti olmadığı için faturalanamayan onaylı zaman var */
  readonly unpricedTime: boolean
  /** Sözleşme bedelinin kilometre taşına bağlanmayan kısmı var */
  readonly unplannedContract: boolean
  /** Sözleşme türünün gerektirdiği ücret, bedel ya da kilometre taşı girilmiş */
  readonly billingReady: boolean
}
export interface Signal {
  readonly code: SignalCode
  readonly tone: SignalTone
}

/** Takvim ile iş arasındaki farkın uyarıya döndüğü eşik (puan) */
const BEHIND = 20

/** Projeyi başlatmadan önceki adımlar */
export const setupOf = (f: Pick<HealthFacts, 'members' | 'tasks' | 'budgetPercent' | 'billingReady'>): Array<{ id: SetupStep; done: boolean }> => [
  { id: 'billing', done: f.billingReady },
  { id: 'team', done: f.members > 0 },
  { id: 'tasks', done: f.tasks.total > 0 },
  { id: 'budget', done: f.budgetPercent !== null },
]

/** Önemliden önemsize sıralı konular. Hazırlıktaki proje adımlarını `setupOf` ile gösterir; ona yazılmış zaman yine onay ve fatura bekler. */
export function signalsOf(f: HealthFacts): Signal[] {
  if (f.status === 'cancelled') return []
  const out: Signal[] = []
  const add = (when: boolean, code: SignalCode, tone: SignalTone) => void (when && out.push({ code, tone }))
  const money = () => {
    add(f.readyToInvoice, 'ready-to-invoice', 'info')
    add(f.unpricedTime, 'rate-missing', 'warning')
  }
  if (f.status === 'done') {
    money()
    return out
  }
  if (f.status === 'draft') {
    add(f.waitingTime > 0, 'time-waiting', 'info')
    money()
    return out
  }
  const open = f.tasks.total - f.tasks.done
  const overdue = !!f.endDate && f.endDate < f.today
  const over = f.budgetPercent !== null && f.budgetPercent >= 100
  const finished = f.tasks.total > 0 && open === 0
  add(overdue && !finished, 'overdue', 'danger')
  add(over, 'budget-over', 'danger')
  add(f.tasks.late > 0, 'tasks-late', 'danger')
  add(f.lateMilestones > 0, 'milestones-late', 'warning')
  add(!over && f.alertPercent > 0 && (f.budgetPercent ?? 0) >= f.alertPercent, 'budget-alert', 'warning')
  add(!overdue && f.progressPercent !== null && f.elapsedPercent !== null && f.elapsedPercent - f.progressPercent >= BEHIND, 'behind', 'warning')
  add(f.waitingTime > 0, 'time-waiting', 'info')
  money()
  add(f.unplannedContract, 'milestones-unplanned', 'warning')
  add(f.tasks.unassigned > 0, 'tasks-unassigned', 'info')
  add(f.tasks.unplanned > 0, 'tasks-unplanned', 'info')
  add(finished && f.waitingTime === 0 && !f.readyToInvoice, 'ready-to-close', 'info')
  return out
}

export const levelOf = (signals: readonly Signal[]): HealthLevel =>
  signals.some((s) => s.tone === 'danger') ? 'critical' : signals.some((s) => s.tone === 'warning') ? 'risk' : 'good'

export interface Work {
  readonly id: string
  readonly parentId: string | null
  readonly done: boolean
  /** Tahmini süre; girilmemişse 0 */
  readonly estimate: number
}

/**
 * İlerleme: biten işin tahmini süreye oranı. Bir işin bile tahmini yoksa işler eşit sayılır. Alt görevi olan görev
 * sayılmaz, işi alt görevlerindedir. Harcanan süre ilerleme değildir: bütçesini aşan iş "bitti" görünmesin.
 */
export function progressOf(tasks: readonly Work[]): number | null {
  const parents = new Set(tasks.map((t) => t.parentId))
  const leaves = tasks.filter((t) => !parents.has(t.id))
  if (!leaves.length) return null
  const weighted = leaves.every((t) => t.estimate > 0)
  const weight = (t: Work) => (weighted ? t.estimate : 1)
  const sum = (list: readonly Work[]) => list.reduce((total, t) => total + weight(t), 0)
  return Math.floor((sum(leaves.filter((t) => t.done)) * 100) / sum(leaves))
}

/** Proje süresinin geçen kısmı; tarihleri eksikse null */
export function elapsedOf(start: string | null, end: string | null, today: string): number | null {
  if (!start || !end || end <= start) return null
  const at = (d: string) => Date.parse(d)
  return Math.max(0, Math.min(100, Math.floor(((at(today) - at(start)) * 100) / (at(end) - at(start)))))
}
