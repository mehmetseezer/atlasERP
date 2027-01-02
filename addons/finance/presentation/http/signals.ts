/** Fatura, cari ve tahsilatın aşamaları ile "sırada ne var" metinleri; kayıt sayfaları ve çalışma alanı aynı dili kullanır (ADR-0081). */
import { __, translated } from '@atlas/kernel'
import { localDate, type HttpRequestContext } from '@atlas/sdk'
import { CollectionChannelOptions, CollectionResultOptions, type CollectionNoteDto, type CollectionStateDto, type InvoiceDetailDto, type PartnerAccountDto } from '../../contracts/index.ts'
import { invoiceSignals, invoiceStages, type InvoiceSignal, type InvoiceStage } from '../../application/progress.ts'
import { dmy, trMoney } from './form-errors.ts'

export interface Todo {
  readonly tone: 'danger' | 'warning' | 'info'
  readonly title: string
  readonly detail: string
  /** `form`: sayfadaki süreç formunun kimliği. İşi yapma izni yoksa null: konu yine görünür. */
  readonly action: { readonly text: string; readonly href?: string; readonly form?: string; readonly primary?: boolean } | null
}

const TONES = ['danger', 'warning', 'info']
export const byTone = (a: Todo, b: Todo): number => TONES.indexOf(a.tone) - TONES.indexOf(b.tone)
export const daysUntil = (date: string, from = localDate(new Date())): number => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
export const addDays = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

// --- Fatura -------------------------------------------------------------------------------------

const STAGE: Record<Exclude<InvoiceStage, 'payment'>, string> = translated({ draft: 'Taslak', approval: 'Onay', posted: 'Kesinleşti' })

export interface InvoiceContext {
  readonly doc: InvoiceDetailDto
  /** Parası bize gelecek belge */
  readonly collects: boolean
  readonly numberMissing: boolean
  /** Carinin faturaya bağlanmamış parası (TL); bilinmiyorsa boş */
  readonly unapplied: string
  readonly canPost: boolean
  readonly canSettle: boolean
  readonly canRelease: boolean
  readonly payHref: string
  readonly partnerHref: string
}

export function invoiceView(c: InvoiceContext): { steps: Array<{ label: string; state: string }>; todos: Todo[] } {
  const { doc } = c
  const today = localDate(new Date())
  const open = doc.status === 'posted' && Number(doc.residual) > 0
  const steps = invoiceStages({ status: doc.status, inApproval: doc.status === 'pending_approval' || !!doc.approvalRequestId, open }).map((s) => ({
    label: s.id === 'payment' ? (c.collects ? __('Tahsilat') : __('Ödeme')) : STAGE[s.id],
    state: s.state,
  }))
  const left = `${trMoney(doc.residual)} ${doc.currencyCode}`
  // Taksitli faturada ilk açık taksidin günü geçerlidir.
  const due = doc.installments.find((i) => Number(i.residual) > 0)?.dueDate ?? doc.dueDate
  const pay = c.payHref ? { text: c.collects ? __('Tahsilat al') : __('Ödeme yap'), href: c.payHref } : null
  const text: Record<InvoiceSignal, () => Omit<Todo, 'tone'>> = {
    'lines-missing': () => ({ title: __('Satırları ekleyin'), detail: __('Satır girilince vergi ve toplam hesaplanır.'), action: { text: __('Satır ekle'), href: '#lines' } }),
    'number-missing': () => ({ title: __('Karşı tarafın belge numarası eksik'), detail: __('Gelen belgenin üzerindeki numara girilmeden fatura kesinleşmez.'), action: null }),
    'ready-to-post': () => ({ title: __('Kesinleştirmeye hazır'), detail: __('Kesinleşince numara verilir ve {amount} cari hesaba yazılır.', { amount: `${trMoney(doc.totals.payable)} ${doc.currencyCode}` }), action: { text: __('Kesinleştir'), form: 'act-post', primary: true } }),
    'waiting-post': () => ({ title: __('Kesinleştirilmesi bekleniyor'), detail: __('Kesinleştirme yetkisi olan bir kişi faturayı tamamlayacak.'), action: null }),
    'in-approval': () => ({ title: __('Yönetim onayında'), detail: __('Onaylanınca kendiliğinden kesinleşir.'), action: doc.approvalRequestId ? { text: __('Onay talebini aç'), href: `/base/approvals/${doc.approvalRequestId}` } : null }),
    held: () => ({ title: __('Ödemesi durduruldu'), detail: doc.holdReason, action: c.canRelease ? { text: __('Ödemeye aç'), form: 'act-release' } : null }),
    unapplied: () => ({
      title: c.collects ? __('Müşterinin faturaya bağlanmamış parası var') : __('Tedarikçiye faturasız ödeme yapılmış'),
      detail: __('{amount} TL açık faturalara bağlanabilir.', { amount: trMoney(c.unapplied) }),
      action: { text: c.canSettle ? __('Faturaya bağla') : __('Cariyi aç'), href: `${c.partnerHref}#open-items` },
    }),
    overdue: () => ({
      title: c.collects ? __('Tahsilatı {days} gün gecikti', { days: -daysUntil(due) }) : __('Ödemesi {days} gün gecikti', { days: -daysUntil(due) }),
      detail: __('Kalan {amount}, vadesi {date}', { amount: left, date: dmy(due) }),
      action: pay ? { ...pay, primary: true } : null,
    }),
    'due-soon': () => ({
      title: daysUntil(due) ? __('Vadesine {days} gün kaldı', { days: daysUntil(due) }) : __('Vadesi bugün'),
      detail: __('Kalan {amount}', { amount: left }),
      action: pay ? { ...pay, primary: true } : null,
    }),
    'waiting-due': () => ({ title: c.collects ? __('Vadesi bekleniyor') : __('Ödeme günü bekleniyor'), detail: __('Kalan {amount}, vadesi {date}', { amount: left, date: dmy(due) }), action: pay }),
  }
  const todos = invoiceSignals({
    status: doc.status,
    collects: c.collects,
    inApproval: doc.status === 'pending_approval',
    lineCount: doc.lines.length,
    numberMissing: c.numberMissing,
    canPost: c.canPost,
    open,
    partial: doc.paymentState === 'partial',
    dueDate: due,
    today,
    held: !!doc.holdReason,
    unapplied: Number(c.unapplied) > 0,
  }).map((s): Todo => ({ tone: s.tone, ...text[s.code]() }))
  // Gecikmiş alacakta para gelmediyse sıradaki iş müşteriyi aramaktır.
  const covered = doc.currencyCode === 'TRY' && Number(c.unapplied) >= Number(doc.residual)
  // Parası zaten gelmişse önce o para bağlanır; yeniden tahsilat alınmaz, müşteri aranmaz.
  if (open && !doc.holdReason && covered) return { steps, todos: todos.filter((t) => t.action?.href?.endsWith('#open-items')) }
  if (c.collects && open && due < today && doc.type === 'sale')
    todos.splice(1, 0, { tone: 'warning', title: __('Müşteriyle görüşün'), detail: __('Görüşmeyi ve ödeme sözünü cari sayfasına yazın; söz günü gelince hatırlatılır.'), action: { text: __('Görüşme yaz'), href: `${c.partnerHref}#collection` } })
  return { steps, todos }
}

// --- Tahsilat ve cari ---------------------------------------------------------------------------

export const COLLECTION_STATE: Record<CollectionStateDto, { text: string; variant: string }> = translated({
  broken: { text: 'Söz tutulmadı', variant: 'danger' },
  due: { text: 'Aranacak', variant: 'warning' },
  new: { text: 'Hiç görüşülmedi', variant: 'warning' },
  disputed: { text: 'İtiraz var', variant: 'warning' },
  promised: { text: 'Söz verdi', variant: 'info' },
  waiting: { text: 'Yanıt bekleniyor', variant: 'neutral' },
})
const RESULT = new Map<string, () => string>(CollectionResultOptions.map((o) => [o.value, () => o.label]))
const CHANNEL = new Map<string, () => string>(CollectionChannelOptions.map((o) => [o.value, () => o.label]))
export const channelText = (n: CollectionNoteDto): string => CHANNEL.get(n.channel)?.() ?? n.channel

/** "Ödeme sözü: 12.01.2027, 45.000,00 TL" */
export function noteText(n: CollectionNoteDto): string {
  if (n.result === 'promised') return __('Ödeme sözü: {date}, {amount} TL', { date: dmy(n.promiseDate), amount: trMoney(n.promiseAmount) })
  return RESULT.get(n.result)?.() ?? n.result
}

/** Müşterinin gecikmiş alacağı için sıradaki adım; cari sayfası ve çalışma alanı kullanır. */
export function collectionTodo(r: { state: CollectionStateDto; overdue: string; oldestDays: number; last: CollectionNoteDto | null }, href: string, canNote: boolean): Todo {
  const debt = __('{amount} TL, en eskisi {days} gün gecikti', { amount: trMoney(r.overdue), days: r.oldestDays })
  const action = canNote ? { text: __('Görüşme yaz'), href: `${href}#collection`, primary: r.state === 'broken' } : null
  const { last } = r
  if (r.state === 'broken') return { tone: 'danger', title: __('Ödeme sözü tutulmadı'), detail: [last && __('{date} için {amount} TL söz verilmişti', { date: dmy(last.promiseDate), amount: trMoney(last.promiseAmount) }), debt].filter(Boolean).join(' · '), action }
  if (r.state === 'new') return { tone: 'warning', title: __('Gecikmiş alacak için henüz aranmadı'), detail: debt, action }
  if (r.state === 'due') return { tone: 'warning', title: __('Yeniden arama günü geldi'), detail: [debt, last ? noteText(last) : ''].filter(Boolean).join(' · '), action }
  if (r.state === 'disputed') return { tone: 'warning', title: __('Müşteri borca itiraz etti'), detail: [last?.note, debt].filter(Boolean).join(' · '), action }
  if (r.state === 'promised') return { tone: 'info', title: __('Müşteri ödeme sözü verdi'), detail: [last ? noteText(last) : '', debt].filter(Boolean).join(' · '), action }
  return { tone: 'info', title: __('Yanıt bekleniyor'), detail: [debt, last ? __('{date} günü yeniden aranacak', { date: dmy(last.followUpOn) }) : ''].filter(Boolean).join(' · '), action }
}

export function partnerTodos(ctx: HttpRequestContext, a: PartnerAccountDto, can: { note: boolean; settle: boolean; pay: boolean }): Todo[] {
  const self = ctx.url('partners.show', { id: a.id })
  const out: Todo[] = []
  if (a.state) out.push(collectionTodo({ state: a.state, overdue: a.receivable.overdue, oldestDays: a.receivable.oldestDays, last: a.notes[0] ?? null }, '', can.note))
  const bind = can.settle ? { text: __('Faturaya bağla'), href: '#open-items' } : null
  if (Number(a.receivable.unapplied) > 0 && Number(a.receivable.total) > 0)
    out.push({ tone: 'warning', title: __('Faturaya bağlanmamış tahsilat var'), detail: __('{amount} TL hangi faturanın parası belli değil; bağlanınca gecikme de düşer.', { amount: trMoney(a.receivable.unapplied) }), action: bind })
  if (Number(a.payable.unapplied) > 0 && Number(a.payable.total) > 0)
    out.push({ tone: 'warning', title: __('Faturaya bağlanmamış ödeme var'), detail: __('{amount} TL açık faturalara bağlanabilir.', { amount: trMoney(a.payable.unapplied) }), action: bind })
  const limit = a.creditLimitCurrency === 'TRY' ? Number(a.creditLimit ?? 0) : 0
  if (limit > 0 && Number(a.exposure) > limit)
    out.push({ tone: 'danger', title: __('Kredi limiti aşıldı'), detail: __('Limit {limit} TL, risk {exposure} TL', { limit: trMoney(a.creditLimit!), exposure: trMoney(a.exposure) }), action: null })
  if (a.riskStatus === 'blocked') out.push({ tone: 'warning', title: __('Cari bloke'), detail: __('Yeni satış siparişi onaylanmaz. Borç kapanınca cari kartından açılır.'), action: null })
  if (Number(a.payable.overdue) > 0)
    out.push({
      tone: 'warning',
      title: __('Bu cariye ödememiz gecikti'),
      detail: __('{amount} TL, en eskisi {days} gün gecikti', { amount: trMoney(a.payable.overdue), days: a.payable.oldestDays }),
      action: can.pay ? { text: __('Ödeme yap'), href: `${ctx.url('payments.new')}?partner=${a.id}` } : { text: __('Açık kalemler'), href: `${self}#open-items` },
    })
  return out.sort(byTone)
}
