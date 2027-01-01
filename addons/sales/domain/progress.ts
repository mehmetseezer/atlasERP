/**
 * Satış işinin ilerleyişi (ADR-0070): siparişin aşamaları, teslim tarihi ve belgenin dikkat isteyen konuları. Yalnızca
 * sayılara ve durumlara bakar; metin ve bağlantı sunum katmanındadır.
 */
type StageState = 'done' | 'current' | 'todo'

/** Geçerli teslim tarihi: söz verilen, yoksa müşterinin istediği tarih; ikisi de yoksa boş. */
export const dueDate = (o: { readonly committed_date: string; readonly requested_date: string }): string => o.committed_date || o.requested_date

export const isLateOrder = (o: { readonly status: string; readonly deliveryStatus: string; readonly dueDate: string }, today: string): boolean =>
  o.status === 'confirmed' && o.deliveryStatus !== 'full' && !!o.dueDate && o.dueDate < today

export type OrderStage = 'draft' | 'approval' | 'delivery' | 'invoice' | 'payment'
export type SignalTone = 'danger' | 'warning' | 'info'
export interface Signal<C extends string> {
  readonly code: C
  readonly tone: SignalTone
}

export interface OrderFacts {
  readonly status: string
  readonly deliveryStatus: string
  readonly dueDate: string
  readonly today: string
  readonly productLines: number
  readonly submitted: boolean
  /** Kullanıcı siparişi kendisi onaylayabiliyor */
  readonly canConfirm: boolean
  readonly customerBlocked: boolean
  /** Taslakta: bu sipariş onaylanırsa kredi limiti aşılır */
  readonly overLimit: boolean
  /** Taslakta: müşterinin vadesi geçmiş borcu var */
  readonly customerOverdue: boolean
  /** Taslakta: serbest stoğu yetmeyen satır sayısı */
  readonly shortLines: number
  /** Açık sevk emrinin durumu; emir yoksa 'none', sevkler görülemiyorsa null */
  readonly transfer: 'none' | 'waiting' | 'ready' | null
  /** Faturalanabilir miktar var */
  readonly invoiceable: boolean
  readonly hasDraftInvoice: boolean
  readonly invoiceStatus: string
  /** Kesinleşen faturaların kapanmamış kısmı; faturalar görülemiyorsa null */
  readonly unpaid: 'none' | 'open' | 'overdue' | null
}

const ORDER_STAGES: readonly OrderStage[] = ['draft', 'approval', 'delivery', 'invoice', 'payment']

/** Siparişin aşamaları. İptal edilen siparişte aşama yoktur; tahsilat yalnızca faturaları görebilene gösterilir. */
export function orderStages(f: Pick<OrderFacts, 'status' | 'submitted' | 'deliveryStatus' | 'invoiceStatus' | 'unpaid'>): Array<{ id: OrderStage; state: StageState }> {
  if (f.status === 'cancelled') return []
  const approved = f.status === 'confirmed' || f.status === 'done'
  const invoiced = f.invoiceStatus === 'full'
  const done: Record<OrderStage, boolean> = {
    draft: f.status !== 'draft' || f.submitted,
    approval: approved,
    // Kapatılan siparişin kalan miktarı iptal edilmiştir: sevk ve fatura beklenmez.
    delivery: approved && (f.deliveryStatus === 'full' || f.status === 'done'),
    invoice: approved && (invoiced || f.status === 'done'),
    payment: approved && (invoiced || f.status === 'done') && f.unpaid === 'none',
  }
  const stages = ORDER_STAGES.filter((s) => s !== 'payment' || f.unpaid !== null)
  const current = stages.find((s) => !done[s])
  return stages.map((id) => ({ id, state: done[id] ? 'done' : id === current ? 'current' : 'todo' }))
}

export type OrderSignal =
  | 'lines-missing'
  | 'customer-blocked'
  | 'over-limit'
  | 'customer-overdue'
  | 'stock-short'
  | 'ready-to-submit'
  | 'waiting-confirmation'
  | 'ready-to-confirm'
  | 'in-approval'
  | 'on-hold'
  | 'delivery-late'
  | 'delivery-date-missing'
  | 'delivery-waiting-stock'
  | 'delivery-ready'
  | 'delivery-missing'
  | 'invoice-draft'
  | 'ready-to-invoice'
  | 'payment-overdue'
  | 'payment-open'

const WEIGHT: Record<SignalTone, number> = { danger: 0, warning: 1, info: 2 }

/** Siparişin dikkat isteyen konuları, önemliden önemsize. */
export function orderSignals(f: OrderFacts): Array<Signal<OrderSignal>> {
  const out: Array<Signal<OrderSignal>> = []
  const add = (when: boolean, code: OrderSignal, tone: SignalTone) => void (when && out.push({ code, tone }))
  if (f.status === 'draft') {
    if (f.productLines === 0) return [{ code: 'lines-missing', tone: 'info' }]
    add(f.customerBlocked, 'customer-blocked', 'danger')
    add(f.overLimit, 'over-limit', 'warning')
    add(f.customerOverdue, 'customer-overdue', 'warning')
    add(f.shortLines > 0, 'stock-short', 'warning')
    if (f.customerBlocked) return out
    if (f.canConfirm) add(true, 'ready-to-confirm', 'info')
    else add(true, f.submitted ? 'waiting-confirmation' : 'ready-to-submit', 'info')
    return out
  }
  if (f.status === 'pending_approval') return [{ code: 'in-approval', tone: 'info' }]
  if (f.status === 'on_hold') return [{ code: 'on-hold', tone: 'danger' }]
  if (f.status !== 'confirmed' && f.status !== 'done') return out
  if (f.status === 'confirmed' && f.deliveryStatus !== 'full') {
    add(isLateOrder(f, f.today), 'delivery-late', 'danger')
    add(f.transfer === 'waiting', 'delivery-waiting-stock', 'warning')
    add(f.transfer === 'none', 'delivery-missing', 'warning')
    add(!f.dueDate, 'delivery-date-missing', 'warning')
    add(f.transfer === 'ready', 'delivery-ready', 'info')
  }
  add(f.unpaid === 'overdue', 'payment-overdue', 'danger')
  add(f.hasDraftInvoice, 'invoice-draft', 'info')
  add(!f.hasDraftInvoice && f.invoiceable, 'ready-to-invoice', 'info')
  add(f.unpaid === 'open', 'payment-open', 'info')
  return out.sort((a, b) => WEIGHT[a.tone] - WEIGHT[b.tone])
}

export type QuotationSignal =
  | 'lines-missing'
  | 'stock-short'
  | 'ready-to-send'
  | 'follow-up-due'
  | 'follow-up-planned'
  | 'follow-up-missing'
  | 'expires-soon'
  | 'expired'
  | 'order-missing'

export interface QuotationFacts {
  readonly status: string
  readonly productLines: number
  readonly shortLines: number
  readonly validUntil: string
  readonly followUpDate: string
  readonly today: string
  /** Bu tarihe kadar dolacak teklif "süresi doluyor" sayılır */
  readonly soon: string
  readonly hasOrder: boolean
}

export function quotationSignals(f: QuotationFacts): Array<Signal<QuotationSignal>> {
  if (f.status === 'expired') return [{ code: 'expired', tone: 'warning' }]
  if (f.status === 'won') return f.hasOrder ? [] : [{ code: 'order-missing', tone: 'warning' }]
  if (f.status !== 'draft' && f.status !== 'sent') return []
  if (f.productLines === 0) return [{ code: 'lines-missing', tone: 'info' }]
  const out: Array<Signal<QuotationSignal>> = []
  if (f.validUntil <= f.soon) out.push({ code: 'expires-soon', tone: 'warning' })
  if (f.shortLines > 0) out.push({ code: 'stock-short', tone: 'warning' })
  if (f.status === 'draft') out.push({ code: 'ready-to-send', tone: 'info' })
  else if (!f.followUpDate) out.push({ code: 'follow-up-missing', tone: 'warning' })
  else if (f.followUpDate <= f.today) out.push({ code: 'follow-up-due', tone: 'warning' })
  else out.push({ code: 'follow-up-planned', tone: 'info' })
  return out
}

export type QuotationStage = 'draft' | 'sent' | 'decision' | 'order'
/** Teklifin aşamaları; kaybedilen ya da yenilenen teklif karar aşamasında kapanmıştır. */
export function quotationStages(f: { readonly status: string; readonly hasOrder: boolean }): Array<{ id: QuotationStage; state: StageState }> {
  if (f.status === 'superseded') return []
  const closed = f.status === 'won' || f.status === 'lost'
  const done: Record<QuotationStage, boolean> = { draft: f.status !== 'draft', sent: closed || f.status === 'expired' || f.status === 'sent', decision: closed, order: f.hasOrder }
  const stages = (['draft', 'sent', 'decision', 'order'] as const).filter((s) => s !== 'order' || f.status !== 'lost')
  const current = stages.find((s) => !done[s])
  return stages.map((id) => ({ id, state: done[id] ? 'done' : id === current ? 'current' : 'todo' }))
}

/**
 * Kazanma oranı: sonuçlanan tekliflerde kazanılanların payı (tam yüzde). Süresi dolan teklif de kaybedilmiştir; sonuçlanan
 * yoksa null.
 */
export const winRate = (won: number, lost: number, expired: number): number | null => {
  const closed = won + lost + expired
  return closed ? Math.round((won * 100) / closed) : null
}
