/** Sipariş ve teklif isteğinin aşamaları ve "sırada ne var" metinleri; kayıt sayfası ile çalışma alanı aynı dili kullanır (ADR-0072). */
import { __, translated } from '@atlas/kernel'
import { localDate } from '@atlas/sdk'
import type { PurchaseLineInsightDto, PurchaseOrderBillingDto, PurchaseOrderDetailDto, PurchaseOrderDocumentsDto, RfqDetailDto, SupplierCardDto } from '../../contracts/index.ts'
import { PRICE_RISE_PERCENT, dueDate, orderSignals, orderStages, rfqSignals, type OrderFacts, type OrderStage } from '../../application/progress.ts'
import { dmy, trMoney } from './form-errors.ts'

export interface Todo {
  readonly tone: 'danger' | 'warning' | 'info'
  readonly title: string
  readonly detail: string
  /** `form`: sayfadaki süreç formunun kimliği. İşi yapma izni yoksa null: konu yine görünür. */
  readonly action: { readonly text: string; readonly href?: string; readonly form?: string; readonly primary?: boolean } | null
}

const ORDER_STAGE: Record<OrderStage, string> = translated({ draft: 'Taslak', approval: 'Onay', supplier: 'Tedarikçi teyidi', receipt: 'Mal kabul', bill: 'Fatura', payment: 'Ödeme' })

export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
const day = (iso: string) => (iso ? dmy(localDate(new Date(iso))) : '')
export const orderDue = (o: { readonly promisedDate: string; readonly expectedDate: string }) => dueDate({ promised_date: o.promisedDate, expected_date: o.expectedDate })

export interface OrderContext {
  readonly order: PurchaseOrderDetailDto
  readonly card: SupplierCardDto | null
  readonly insights: readonly PurchaseLineInsightDto[]
  readonly documents: PurchaseOrderDocumentsDto | null
  readonly billing: PurchaseOrderBillingDto
  readonly canRequestReceipt: boolean
  readonly canEmail: boolean
  /** Teyit için tanınan gün */
  readonly ackDays: number
  readonly can: Readonly<Record<string, boolean>>
}

export const openReceipt = (d: PurchaseOrderDocumentsDto | null) => d?.receipts?.find((t) => !t.isReturn && t.status !== 'done' && t.status !== 'cancelled')

function orderFacts(c: OrderContext): OrderFacts {
  const { order: o, documents: d } = c
  const now = localDate(new Date())
  const debts = d?.bills?.filter((b) => !b.isReturn && Number(b.residual) > 0)
  return {
    status: o.status,
    receiptStatus: o.receiptStatus,
    billStatus: o.billStatus,
    dueDate: orderDue(o),
    today: now,
    lineCount: o.lines.length,
    canConfirm: !!c.can['purchase.order.confirm'],
    supplierBlocked: c.card?.riskStatus === 'blocked',
    risenLines: c.insights.filter((i) => (i.last?.changePercent ?? 0) >= PRICE_RISE_PERCENT).length,
    cheaperLines: c.insights.filter((i) => i.cheaper).length,
    sent: !!o.sentAt,
    acknowledged: !!o.acknowledgedAt,
    ackOverdue: !!o.sentAt && addDays(localDate(new Date(o.sentAt)), c.ackDays) <= now,
    receiptOrder: openReceipt(d) ? 'open' : c.canRequestReceipt ? 'none' : null,
    openMismatches: d?.openMismatches ?? 0,
    billable: c.billing.canBill,
    hasDraftBill: !!c.billing.openBillId,
    unpaid: !debts ? null : debts.some((b) => b.dueDate < now) ? 'overdue' : debts.length ? 'open' : 'none',
  }
}

export function orderSteps(c: OrderContext) {
  const o = c.order
  const facts = orderFacts(c)
  const hints: Record<OrderStage, string> = {
    draft: '',
    approval: day(o.confirmedAt),
    supplier: o.acknowledgedAt ? day(o.acknowledgedAt) : o.sentAt ? __('{date} iletildi', { date: day(o.sentAt) }) : '',
    receipt: o.receiptStatus === 'partial' ? __('Kısmen geldi') : o.receiptStatus === 'none' && facts.dueDate ? dmy(facts.dueDate) : '',
    bill: o.billStatus === 'partial' ? __('Kısmen faturalandı') : '',
    payment: facts.unpaid === 'overdue' ? __('Vadesi geçti') : '',
  }
  return orderStages(facts).map((s) => ({ label: ORDER_STAGE[s.id], state: s.state, ...(hints[s.id] ? { hint: hints[s.id] } : {}) }))
}

export function orderTodos(c: OrderContext): Todo[] {
  const { order: o, documents: d, can } = c
  const facts = orderFacts(c)
  const receipt = openReceipt(d)
  const receiptLink = receipt ? { text: __('Mal kabul emrine bak'), href: `/stock/transfers/${receipt.id}` } : null
  const acknowledge = (text: string, primary = false) => (can['purchase.order.update'] ? { text, href: '#acknowledge', primary } : null)
  const owed = d?.bills?.filter((b) => !b.isReturn && Number(b.residual) > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]
  const lines = { text: __('Satırlara bak'), href: '#lines' }
  return orderSignals(facts).map(({ code, tone }): Todo => {
    switch (code) {
      case 'lines-missing':
        return { tone, title: __('Alınacak ürünleri ekleyin'), detail: __('Fiyat sözleşmeden, tedarikçi fiyatından ya da son alıştan gelir.'), action: { ...lines, text: __('Satır ekle'), primary: true } }
      case 'supplier-blocked':
        return { tone, title: __('Tedarikçi blokede'), detail: __('Risk durumu "Bloke" olan tedarikçinin siparişi onaylanamaz.'), action: { text: __('Tedarikçiyi aç'), href: `/contacts/partners/${o.supplierId}` } }
      case 'price-risen':
        return { tone, title: __('{count} satır son alıştan pahalı', { count: facts.risenLines }), detail: __('Fiyat son alışa göre en az %{percent} arttı. Onaylamadan önce tedarikçiyle konuşun.', { percent: PRICE_RISE_PERCENT }), action: lines }
      case 'cheaper-supplier':
        return { tone, title: __('{count} satır başka tedarikçide daha ucuz', { count: facts.cheaperLines }), detail: __('Tedarikçi ve fiyatı satırın altında yazar.'), action: lines }
      case 'ready-to-confirm':
        return { tone, title: __('Sipariş onaya hazır'), detail: __('Onaylayınca tedarikçiye gönderebilirsiniz; tutar onay kuralına takılırsa yöneticiye gider.'), action: { text: __('Onayla'), form: 'act-confirm', primary: true } }
      case 'waiting-confirmation':
        return { tone, title: __('Sipariş onaylanmadı'), detail: __('Siparişi onaylama yetkisi olan biri onaylayınca tedarikçiye gönderilir.'), action: null }
      case 'in-approval':
        return { tone, title: __('Yönetim onayını bekliyor'), detail: o.approvalReason, action: o.approvalRequestId ? { text: __('Onay talebini aç'), href: `/base/approvals/${o.approvalRequestId}` } : null }
      case 'receipt-late':
        return { tone, title: __('Teslim gecikti'), detail: __('{date} günü gelecekti. Tedarikçiyi arayıp yeni günü yazın.', { date: dmy(facts.dueDate) }), action: acknowledge(__('Yeni günü yaz'), true) ?? receiptLink }
      case 'mismatch-open':
        return { tone, title: __('{count} fatura farkı karar bekliyor', { count: facts.openMismatches }), detail: __('Faturadaki miktar ya da fiyat siparişle tutmuyor.'), action: { text: __('Farklara bak'), href: '/purchase/match-exceptions', primary: true } }
      case 'not-sent':
        return {
          tone,
          title: __('Sipariş tedarikçiye gönderilmedi'),
          detail: c.canEmail ? __('PDF çıktısı e-postayla gider, tedarikçiden teyit istenir.') : __('Çıktıyı tedarikçiye iletip iletildi olarak işaretleyin.'),
          action: c.canEmail ? { text: __('E-posta ile gönder'), href: '#email', primary: true } : can['purchase.order.update'] ? { text: __('İletildi işaretle'), form: 'act-sent', primary: true } : null,
        }
      case 'ack-missing':
        return { tone, title: __('Tedarikçinin teyidi bekleniyor'), detail: facts.ackOverdue ? __('{date} günü iletildi, yanıt gelmedi. Tedarikçiyi arayın.', { date: day(o.sentAt) }) : __('{date} günü iletildi. Yanıt gelince teslim gününü yazın.', { date: day(o.sentAt) }), action: acknowledge(__('Teyidi yaz'), true) }
      case 'date-missing':
        return { tone, title: __('Teslim günü belli değil'), detail: __('Gün yazılmadan gecikme izlenemez; depo da hazırlık yapamaz.'), action: acknowledge(__('Günü yaz')) }
      case 'receipt-missing':
        return { tone, title: __('Bekleyen miktarın mal kabul emri yok'), detail: __('Depo gelecek malı görmüyor.'), action: { text: __('Mal kabul emri aç'), form: 'act-request-receipt', primary: true } }
      case 'receipt-waiting':
        return { tone, title: __('Mal bekleniyor'), detail: facts.dueDate ? __('Teslim günü {date}. Depo kabulü tamamlayınca fatura işlenir.', { date: dmy(facts.dueDate) }) : __('Depo kabulü tamamlayınca fatura işlenir.'), action: receiptLink }
      case 'bill-draft':
        return { tone, title: __('Alış faturası taslakta'), detail: __('Finans kesinleştirince tedarikçiye borç yazılır.'), action: { text: __('Taslak faturayı aç'), href: `/finance/bills/${c.billing.openBillId}` } }
      case 'ready-to-bill':
        return { tone, title: __('Tedarikçinin faturası bekleniyor'), detail: o.billPolicy === 'received' ? __('Gelen malın faturası henüz işlenmedi.') : __('Sipariş miktarının faturası henüz işlenmedi.'), action: { text: __('Alış faturası aç'), form: 'act-bill', primary: true } }
      case 'payment-overdue':
        return { tone, title: __('Ödemenin vadesi geçti'), detail: __('{number}: {amount} {currency}, vade {date}.', { number: owed!.number, amount: trMoney(owed!.residual), currency: owed!.currencyCode, date: dmy(owed!.dueDate) }), action: { text: __('Faturayı aç'), href: `/finance/bills/${owed!.id}` } }
    }
  })
}

export function rfqTodos(r: RfqDetailDto, c: { readonly canCreate: boolean; readonly canAward: boolean; readonly canEmail: boolean; readonly orderHref: (id: string) => string }): Todo[] {
  const drafts = r.orders.filter((o) => o.status === 'draft')
  const missing = r.supplierIds.flatMap((id, i) => (r.bids.some((b) => b.supplierId === id) ? [] : [r.supplierNames[i] ?? ''])).join(', ')
  return rfqSignals({ status: r.status, deadline: r.deadline, today: localDate(new Date()), asked: r.supplierIds.length, received: r.bids.length, draftOrders: drafts.length }).map(({ code, tone }): Todo => {
    switch (code) {
      case 'ready-to-send':
        return {
          tone,
          title: __('Teklif isteği gönderilmeye hazır'),
          detail: c.canEmail ? __('Her tedarikçiye yalnızca kendi adına yazılmış, fiyatsız bir PDF gider.') : __('Tedarikçilere iletip gönderildi olarak işaretleyin.'),
          action: c.canEmail ? { text: __('E-posta ile gönder'), href: '#email', primary: true } : c.canCreate ? { text: __('Gönderildi işaretle'), form: 'act-send', primary: true } : null,
        }
      case 'bids-waiting':
        return { tone, title: __('Teklif bekleniyor'), detail: r.deadline ? __('{suppliers}. Son gün {date}.', { suppliers: missing, date: dmy(r.deadline) }) : missing, action: c.canCreate ? { text: __('Gelen teklifi gir'), href: '#bids' } : null }
      case 'deadline-passed':
        return { tone, title: __('Son gün geçti, teklif vermeyen var'), detail: missing, action: c.canEmail ? { text: __('Yeniden gönder'), href: '#email' } : c.canCreate ? { text: __('Gelen teklifi gir'), href: '#bids' } : null }
      case 'ready-to-award':
        return { tone, title: __('{received} teklif karşılaştırılabilir', { received: r.bids.length }), detail: __('Kalemleri ayrı tedarikçilere verebilirsiniz; her tedarikçi için bir sipariş açılır.'), action: c.canAward ? { text: __('Kazananı seç'), href: '#comparison', primary: true } : null }
      case 'orders-open':
        return { tone, title: __('Açılan sipariş onaylanmadı'), detail: drafts.map((o) => `${o.number} · ${o.supplierName}`).join(', '), action: { text: __('Siparişi aç'), href: c.orderHref(drafts[0]!.id), primary: true } }
    }
  })
}
