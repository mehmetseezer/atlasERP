/**
 * Satın alma işinin ilerleyişi (ADR-0072): siparişin ve teklif isteğinin aşamaları ile dikkat isteyen konuları. Yalnızca
 * sayılara ve durumlara bakar; metin ve bağlantı sunum katmanındadır.
 */
type StageState = 'done' | 'current' | 'todo'

/** Geçerli teslim günü: tedarikçinin söz verdiği, yoksa bizim beklediğimiz gün; ikisi de yoksa boş. */
export const dueDate = (o: { readonly promised_date: string; readonly expected_date: string }): string => o.promised_date || o.expected_date

export const isLateOrder = (o: { readonly status: string; readonly receiptStatus: string; readonly dueDate: string }, today: string): boolean =>
  o.status === 'confirmed' && o.receiptStatus !== 'full' && !!o.dueDate && o.dueDate < today

/** Fiyat artışı uyarısının eşiği (yüzde): küçük oynamalar her siparişte uyarı üretmesin. */
export const PRICE_RISE_PERCENT = 5

/** İki birim fiyat arasındaki değişim, onda bir yüzde hassasiyetinde; karşılaştırılamıyorsa null. */
export function changePercent(current: string, previous: string): number | null {
  const [now, before] = [Number(current), Number(previous)]
  if (!Number.isFinite(now) || !Number.isFinite(before) || before <= 0) return null
  return Math.round(((now - before) * 1000) / before) / 10
}

export type OrderStage = 'draft' | 'approval' | 'supplier' | 'receipt' | 'bill' | 'payment'
export type SignalTone = 'danger' | 'warning' | 'info'
export interface Signal<C extends string> {
  readonly code: C
  readonly tone: SignalTone
}

export interface OrderFacts {
  readonly status: string
  readonly receiptStatus: string
  readonly billStatus: string
  readonly dueDate: string
  readonly today: string
  readonly lineCount: number
  /** Kullanıcı siparişi kendisi onaylayabiliyor */
  readonly canConfirm: boolean
  readonly supplierBlocked: boolean
  /** Taslakta: son alışa göre belirgin pahalanan satır sayısı */
  readonly risenLines: number
  /** Taslakta: başka tedarikçide daha ucuz fiyatı olan satır sayısı */
  readonly cheaperLines: number
  readonly sent: boolean
  readonly acknowledged: boolean
  /** Teyit için tanınan süre doldu */
  readonly ackOverdue: boolean
  /** Açık mal kabul emri; 'none': emir yok ve açılabilir, null: bilinmiyor ya da stok kurulu değil */
  readonly receiptOrder: 'open' | 'none' | null
  readonly openMismatches: number
  readonly billable: boolean
  readonly hasDraftBill: boolean
  /** Kesinleşen faturaların ödenmemiş kısmı; faturalar görülemiyorsa null */
  readonly unpaid: 'none' | 'open' | 'overdue' | null
}

const ORDER_STAGES: readonly OrderStage[] = ['draft', 'approval', 'supplier', 'receipt', 'bill', 'payment']

/** Siparişin aşamaları. İptal edilen siparişte aşama yoktur; ödeme yalnızca faturaları görebilene gösterilir. */
export function orderStages(
  f: Pick<OrderFacts, 'status' | 'acknowledged' | 'receiptStatus' | 'billStatus' | 'unpaid'>
): Array<{ id: OrderStage; state: StageState }> {
  if (f.status === 'cancelled') return []
  const approved = f.status === 'confirmed' || f.status === 'done'
  const closed = f.status === 'done'
  const billed = approved && (f.billStatus === 'full' || closed)
  const done: Record<OrderStage, boolean> = {
    draft: f.status !== 'draft',
    approval: approved,
    // Mal gelmeye başladıysa tedarikçi siparişi almıştır; teyit ayrıca beklenmez.
    supplier: approved && (f.acknowledged || f.receiptStatus !== 'none' || closed),
    receipt: approved && (f.receiptStatus === 'full' || closed),
    bill: billed,
    payment: billed && f.unpaid === 'none',
  }
  const stages = ORDER_STAGES.filter((s) => s !== 'payment' || f.unpaid !== null)
  const current = stages.find((s) => !done[s])
  return stages.map((id) => ({ id, state: done[id] ? 'done' : id === current ? 'current' : 'todo' }))
}

export type OrderSignal =
  | 'lines-missing'
  | 'supplier-blocked'
  | 'price-risen'
  | 'cheaper-supplier'
  | 'ready-to-confirm'
  | 'waiting-confirmation'
  | 'in-approval'
  | 'receipt-late'
  | 'mismatch-open'
  | 'not-sent'
  | 'ack-missing'
  | 'date-missing'
  | 'receipt-missing'
  | 'receipt-waiting'
  | 'bill-draft'
  | 'ready-to-bill'
  | 'payment-overdue'

const WEIGHT: Record<SignalTone, number> = { danger: 0, warning: 1, info: 2 }

/** Siparişin dikkat isteyen konuları, önemliden önemsize. */
export function orderSignals(f: OrderFacts): Array<Signal<OrderSignal>> {
  const out: Array<Signal<OrderSignal>> = []
  const add = (when: boolean, code: OrderSignal, tone: SignalTone) => void (when && out.push({ code, tone }))
  if (f.status === 'draft') {
    if (f.lineCount === 0) return [{ code: 'lines-missing', tone: 'info' }]
    add(f.supplierBlocked, 'supplier-blocked', 'danger')
    add(f.risenLines > 0, 'price-risen', 'warning')
    add(f.cheaperLines > 0, 'cheaper-supplier', 'warning')
    if (!f.supplierBlocked) add(true, f.canConfirm ? 'ready-to-confirm' : 'waiting-confirmation', 'info')
    return out
  }
  if (f.status === 'pending_approval') return [{ code: 'in-approval', tone: 'info' }]
  if (f.status !== 'confirmed' && f.status !== 'done') return out
  if (f.status === 'confirmed' && f.receiptStatus !== 'full') {
    const untouched = f.receiptStatus === 'none'
    add(isLateOrder(f, f.today), 'receipt-late', 'danger')
    add(untouched && !f.sent, 'not-sent', 'warning')
    add(untouched && f.sent && !f.acknowledged, 'ack-missing', f.ackOverdue ? 'warning' : 'info')
    add(!f.dueDate && f.sent, 'date-missing', 'warning')
    add(f.receiptOrder === 'none', 'receipt-missing', 'warning')
    add(f.receiptOrder === 'open' && !isLateOrder(f, f.today) && (f.acknowledged || !untouched), 'receipt-waiting', 'info')
  }
  add(f.openMismatches > 0, 'mismatch-open', 'danger')
  add(f.unpaid === 'overdue', 'payment-overdue', 'warning')
  add(f.hasDraftBill, 'bill-draft', 'info')
  add(!f.hasDraftBill && f.billable, 'ready-to-bill', 'info')
  return out.sort((a, b) => WEIGHT[a.tone] - WEIGHT[b.tone])
}

export type RfqSignal = 'ready-to-send' | 'bids-waiting' | 'deadline-passed' | 'ready-to-award' | 'orders-open'
export interface RfqFacts {
  readonly status: string
  readonly deadline: string
  readonly today: string
  readonly asked: number
  readonly received: number
  /** Tekliften açılıp hâlâ taslakta bekleyen sipariş sayısı */
  readonly draftOrders: number
}

export function rfqSignals(f: RfqFacts): Array<Signal<RfqSignal>> {
  if (f.status === 'draft') return [{ code: 'ready-to-send', tone: 'info' }]
  if (f.status === 'awarded') return f.draftOrders ? [{ code: 'orders-open', tone: 'warning' }] : []
  if (f.status !== 'sent' && f.status !== 'bids_received') return []
  const out: Array<Signal<RfqSignal>> = []
  const missing = f.received < f.asked
  const passed = !!f.deadline && f.deadline < f.today
  if (missing) out.push(passed ? { code: 'deadline-passed', tone: 'warning' } : { code: 'bids-waiting', tone: 'info' })
  if (f.received > 0) out.push({ code: 'ready-to-award', tone: missing && !passed ? 'info' : 'warning' })
  return out
}

/** Talep satırının talep edene söylenen durumu */
export type RequestProgress = 'open' | 'rfq' | 'draft' | 'ordered' | 'partial' | 'received'
export function requestProgress(l: {
  readonly inRfq: boolean
  readonly order?: { readonly status: string; readonly qtyOrdered: string; readonly qtyReceived: string } | undefined
}): RequestProgress {
  const o = l.order
  if (!o) return l.inRfq ? 'rfq' : 'open'
  if (o.status === 'draft' || o.status === 'pending_approval') return 'draft'
  const received = Number(o.qtyReceived)
  return received <= 0 ? 'ordered' : received < Number(o.qtyOrdered) ? 'partial' : 'received'
}
