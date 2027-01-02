/**
 * Faturanın ilerleyişi (ADR-0081): aşamaları ve dikkat isteyen konuları. Yalnızca sayılara ve durumlara bakar; metin
 * ve bağlantı sunum katmanındadır.
 */
export type StageState = 'done' | 'current' | 'todo'
export type InvoiceStage = 'draft' | 'approval' | 'posted' | 'payment'
export type SignalTone = 'danger' | 'warning' | 'info'

export interface InvoiceFacts {
  readonly status: string
  /** Tahsil edilecek (out) ya da ödenecek (in) belge */
  readonly collects: boolean
  /** Onaya gönderilmiş: onay aşaması gösterilir */
  readonly inApproval: boolean
  readonly lineCount: number
  /** Karşı tarafın belge numarası gerekiyor ve girilmemiş */
  readonly numberMissing: boolean
  readonly canPost: boolean
  readonly open: boolean
  readonly partial: boolean
  readonly dueDate: string
  readonly today: string
  readonly held: boolean
  /** Carinin faturaya bağlanmamış tahsilatı ya da ödemesi var */
  readonly unapplied: boolean
}

export function invoiceStages(f: Pick<InvoiceFacts, 'status' | 'inApproval' | 'open'>): Array<{ id: InvoiceStage; state: StageState }> {
  if (f.status === 'cancelled') return []
  const posted = f.status === 'posted'
  const done: Record<InvoiceStage, boolean> = { draft: f.status !== 'draft', approval: posted, posted, payment: posted && !f.open }
  const stages = (['draft', 'approval', 'posted', 'payment'] as const).filter((s) => s !== 'approval' || f.inApproval)
  const current = stages.find((s) => !done[s])
  return stages.map((id) => ({ id, state: done[id] ? 'done' : id === current ? 'current' : 'todo' }))
}

export type InvoiceSignal =
  | 'lines-missing'
  | 'number-missing'
  | 'ready-to-post'
  | 'waiting-post'
  | 'in-approval'
  | 'held'
  | 'unapplied'
  | 'overdue'
  | 'due-soon'
  | 'waiting-due'

/** Vadeye bu kadar gün kalınca konu uyarı olur */
export const DUE_SOON_DAYS = 7
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

export function invoiceSignals(f: InvoiceFacts): Array<{ code: InvoiceSignal; tone: SignalTone }> {
  if (f.status === 'draft') {
    if (!f.lineCount) return [{ code: 'lines-missing', tone: 'info' }]
    if (f.numberMissing) return [{ code: 'number-missing', tone: 'warning' }]
    return [{ code: f.canPost ? 'ready-to-post' : 'waiting-post', tone: 'info' }]
  }
  if (f.status === 'pending_approval') return [{ code: 'in-approval', tone: 'info' }]
  if (f.status !== 'posted' || !f.open) return []
  const out: Array<{ code: InvoiceSignal; tone: SignalTone }> = []
  if (f.held) out.push({ code: 'held', tone: 'warning' })
  if (f.unapplied) out.push({ code: 'unapplied', tone: 'warning' })
  if (f.held) return out
  if (f.dueDate < f.today) out.unshift({ code: 'overdue', tone: 'danger' })
  else out.push(f.dueDate <= addDays(f.today, DUE_SOON_DAYS) ? { code: 'due-soon', tone: 'warning' } : { code: 'waiting-due', tone: 'info' })
  return out
}
