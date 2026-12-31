/** Sipariş ve teklifin aşamaları ve "sırada ne var" metinleri; belge sayfası ile çalışma alanı aynı dili kullanır (ADR-0070). */
import { __, translated } from '@atlas/kernel'
import { localDate } from '@atlas/sdk'
import type { CustomerCardDto, LineInsightDto, OrderDocumentsDto, OrderInvoicingDto, QuotationDetailDto, SalesOrderDetailDto } from '../../contracts/index.ts'
import { dmy, trMoney } from '../../application/format.ts'
import { dueDate, orderSignals, orderStages, quotationSignals, quotationStages, type OrderFacts, type OrderStage, type QuotationStage } from '../../application/progress.ts'

export interface Todo {
  readonly tone: 'danger' | 'warning' | 'info'
  readonly title: string
  readonly detail: string
  /** `form`: sayfadaki süreç formunun kimliği. İşi yapma izni yoksa null: konu yine görünür. */
  readonly action: { readonly text: string; readonly href?: string; readonly form?: string; readonly primary?: boolean } | null
}

const ORDER_STAGE: Record<OrderStage, string> = translated({ draft: 'Taslak', approval: 'Onay', delivery: 'Sevk', invoice: 'Fatura', payment: 'Tahsilat' })
const QUOTATION_STAGE: Record<QuotationStage, string> = translated({ draft: 'Taslak', sent: 'Gönderildi', decision: 'Müşteri kararı', order: 'Sipariş' })

const today = () => localDate(new Date())
const day = (iso: string) => dmy(iso.slice(0, 10))
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

export interface OrderContext {
  readonly order: SalesOrderDetailDto
  readonly card: CustomerCardDto | null
  readonly insights: readonly LineInsightDto[]
  readonly documents: OrderDocumentsDto | null
  readonly invoicing: OrderInvoicingDto
  readonly canRequestDelivery: boolean
  readonly can: Readonly<Record<string, boolean>>
}

const due = (o: SalesOrderDetailDto) => dueDate({ committed_date: o.committedDate, requested_date: o.requestedDate })
const products = (lines: ReadonlyArray<{ type: string }>) => lines.filter((l) => l.type === 'product').length

function orderFacts(c: OrderContext): OrderFacts {
  const { order: o, card, documents: d } = c
  const now = today()
  const open = d?.deliveries?.filter((t) => !t.isReturn && t.status !== 'done' && t.status !== 'cancelled')
  const debts = d?.invoices?.filter((i) => !i.isReturn && Number(i.residual) > 0)
  return {
    status: o.status,
    deliveryStatus: o.deliveryStatus,
    dueDate: due(o),
    today: now,
    productLines: products(o.lines),
    submitted: !!o.submittedAt,
    canConfirm: !!c.can['sales.order.confirm'],
    customerBlocked: card?.riskStatus === 'blocked',
    overLimit: typeof card?.available === 'string' && Number(o.totals.totalLocal) > Number(card.available),
    customerOverdue: Number(card?.overdue ?? 0) > 0,
    shortLines: c.insights.filter((l) => l.short).length,
    transfer: !open ? null : open.some((t) => t.status === 'ready') ? 'ready' : open.length ? 'waiting' : c.canRequestDelivery ? 'none' : null,
    invoiceable: c.invoicing.canInvoice,
    hasDraftInvoice: !!c.invoicing.openInvoiceId,
    invoiceStatus: o.invoiceStatus,
    unpaid: !debts ? null : debts.some((i) => i.dueDate < now) ? 'overdue' : debts.length ? 'open' : 'none',
  }
}

export function orderSteps(c: OrderContext) {
  const o = c.order
  const facts = orderFacts(c)
  const hints: Partial<Record<OrderStage, string>> = {
    draft: o.submittedAt ? __('{date} onaya gönderildi', { date: day(o.submittedAt) }) : '',
    approval: o.confirmedAt ? day(o.confirmedAt) : o.status === 'on_hold' ? __('Kredi blokesi') : '',
    delivery: o.deliveryStatus === 'partial' ? __('Kısmen sevk edildi') : o.deliveryStatus !== 'full' && facts.dueDate ? dmy(facts.dueDate) : '',
    invoice: o.invoiceStatus === 'partial' ? __('Kısmen faturalandı') : '',
    payment: facts.unpaid === 'overdue' ? __('Vadesi geçti') : '',
  }
  return orderStages(facts).map((s) => ({ label: ORDER_STAGE[s.id], state: s.state, ...(hints[s.id] ? { hint: hints[s.id] } : {}) }))
}

export function orderTodos(c: OrderContext): Todo[] {
  const { order: o, card, documents: d, can } = c
  const facts = orderFacts(c)
  const canConfirm = facts.canConfirm
  const transfer = d?.deliveries?.find((t) => !t.isReturn && t.status !== 'done' && t.status !== 'cancelled')
  const transferLink = transfer ? { text: __('Sevk emrine bak'), href: `/stock/transfers/${transfer.id}` } : null
  const owed = d?.invoices?.filter((i) => !i.isReturn && Number(i.residual) > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]
  const customer = { text: __('Müşteriyi aç'), href: `/contacts/partners/${o.customerId}` }
  return orderSignals(facts).map(({ code, tone }): Todo => {
    switch (code) {
      case 'lines-missing':
        return { tone, title: __('Satılacak ürünleri ekleyin'), detail: __('Fiyat ve iskonto müşterinin listesinden ve anlaşmasından gelir.'), action: { text: __('Satır ekle'), href: '#lines', primary: true } }
      case 'customer-blocked':
        return { tone, title: __('Müşteri blokede'), detail: __('Risk durumu "Bloke" olan müşterinin siparişi onaylanamaz.'), action: customer }
      case 'over-limit':
        return { tone, title: __('Kredi limiti aşılıyor'), detail: __('Kalan limit {available} TRY, bu sipariş {total} TRY.', { available: trMoney(card!.available!), total: trMoney(o.totals.totalLocal) }), action: null }
      case 'customer-overdue':
        return { tone, title: __('Müşterinin vadesi geçmiş borcu var'), detail: __('{amount} TRY ödenmedi. Yeni siparişten önce ödemeyi konuşun.', { amount: trMoney(card!.overdue!) }), action: customer }
      case 'stock-short':
        return { tone, title: __('{count} satırın stoğu yetmiyor', { count: facts.shortLines }), detail: __('Müşteriye teslim tarihi vermeden önce stoğu ve yoldaki malı kontrol edin.'), action: { text: __('Satırlara bak'), href: '#lines' } }
      case 'ready-to-submit':
        return { tone, title: __('Sipariş onaya hazır'), detail: __('Gönderince satış yöneticinizin listesine düşer, sonucu size bildirilir.'), action: can['sales.order.update'] ? { text: __('Onaya gönder'), form: 'act-submit', primary: true } : null }
      case 'waiting-confirmation':
        return { tone, title: __('Satış yöneticisinin onayını bekliyor'), detail: __('{date} tarihinde gönderildi. Onaylanana kadar değiştirebilirsiniz.', { date: day(o.submittedAt) }), action: null }
      case 'ready-to-confirm':
        return o.submittedAt
          ? { tone, title: __('Onayınızı bekliyor'), detail: __('{date} tarihinde gönderildi. Onaylarsanız sevk emri açılır, düzeltme gerekiyorsa geri verin.', { date: day(o.submittedAt) }), action: { text: __('Onayla'), form: 'act-confirm', primary: true } }
          : { tone, title: __('Sipariş onaya hazır'), detail: __('Onaylayınca numara alır, stok ayrılır ve depoya sevk emri açılır.'), action: { text: __('Onayla'), form: 'act-confirm', primary: true } }
      case 'in-approval':
        return { tone, title: __('Yönetim onayını bekliyor'), detail: o.approvalReason, action: o.approvalRequestId ? { text: __('Onay talebini aç'), href: `/base/approvals/${o.approvalRequestId}` } : null }
      case 'on-hold':
        return { tone, title: __('Kredi blokesinde'), detail: o.holdReason, action: can['sales.order.release-hold'] ? { text: __('Blokeyi kaldır'), href: '#release', primary: true } : null }
      case 'delivery-late':
        return { tone, title: __('Teslim tarihi geçti'), detail: __('{date} günü teslim edilecekti. Müşteriye yeni bir tarih verin.', { date: dmy(facts.dueDate) }), action: canConfirm ? { text: __('Yeni tarih ver'), href: '#promise', primary: true } : transferLink }
      case 'delivery-waiting-stock':
        return { tone, title: __('Sevk emri stok bekliyor'), detail: __('{number} için gereken malın tamamı ayrılamadı.', { number: transfer?.number || __('Sevk emri') }), action: transferLink }
      case 'delivery-missing':
        return { tone, title: __('Kalan miktarın sevk emri yok'), detail: __('Önceki emir kapandı ya da iptal edildi; depo kalan malı görmüyor.'), action: canConfirm ? { text: __('Sevk emri aç'), form: 'act-deliver', primary: true } : null }
      case 'delivery-date-missing':
        return { tone, title: __('Teslim tarihi belli değil'), detail: __('Müşteriye söz verdiğiniz günü yazın; depo sevki o güne göre sıralar.'), action: canConfirm ? { text: __('Tarih ver'), href: '#promise' } : null }
      case 'delivery-ready':
        return { tone, title: __('Mal sevke hazır'), detail: [facts.dueDate >= facts.today ? __('Teslim günü {date}.', { date: dmy(facts.dueDate) }) : '', o.invoiceStatus === 'full' ? __('Depo sevki tamamlayınca teslim biter.') : __('Depo sevki tamamlayınca fatura kesilir.')].filter(Boolean).join(' '), action: transferLink }
      case 'invoice-draft':
        return { tone, title: __('Fatura taslağı kesinleşmedi'), detail: __('Finans taslağı kesinleştirince müşteriye gider.'), action: { text: __('Taslak faturayı aç'), href: `/finance/invoices/${c.invoicing.openInvoiceId}` } }
      case 'ready-to-invoice':
        return { tone, title: __('Fatura kesilebilir'), detail: o.invoicePolicy === 'delivered' ? __('Sevk edilen miktarın faturası henüz açılmadı.') : __('Sipariş miktarının faturası henüz açılmadı.'), action: { text: __('Faturala'), form: 'act-invoice', primary: true } }
      case 'payment-overdue':
      case 'payment-open':
        return {
          tone,
          title: code === 'payment-overdue' ? __('Faturanın vadesi geçti') : __('Tahsilat bekleniyor'),
          detail: __('{number}: {amount} {currency}, vade {date}.', { number: owed!.number, amount: trMoney(owed!.residual), currency: owed!.currencyCode, date: dmy(owed!.dueDate) }),
          action: { text: __('Faturayı aç'), href: `/finance/invoices/${owed!.id}` },
        }
    }
  })
}

export interface QuotationContext {
  readonly quotation: QuotationDetailDto
  readonly insights: readonly LineInsightDto[]
  readonly can: Readonly<Record<string, boolean>>
  readonly canEmail: boolean
  readonly convertHref: string
}

export function quotationSteps(q: QuotationDetailDto) {
  const hints: Partial<Record<QuotationStage, string>> = {
    sent: q.sentAt ? day(q.sentAt) : '',
    decision: q.status === 'won' ? __('Kazanıldı') : q.status === 'lost' ? __('Kaybedildi') : q.status === 'expired' ? __('Süresi doldu') : '',
  }
  return quotationStages({ status: q.status, hasOrder: !!q.orderId }).map((s) => ({ label: QUOTATION_STAGE[s.id], state: s.state, ...(hints[s.id] ? { hint: hints[s.id] } : {}) }))
}

export function quotationTodos(c: QuotationContext): Todo[] {
  const { quotation: q, can } = c
  const now = today()
  const update = can['sales.quotation.update']
  const shortLines = c.insights.filter((l) => l.short).length
  const facts = { status: q.status, productLines: products(q.lines), shortLines, validUntil: q.validUntil, followUpDate: q.followUpDate, today: now, soon: addDays(now, 3), hasOrder: !!q.orderId }
  const follow = (text: string, primary = false) => (update ? { text, href: '#follow-up', primary } : null)
  const last = q.followUpNote ? __('Son not: {note}', { note: q.followUpNote }) : ''
  return quotationSignals(facts).map(({ code, tone }): Todo => {
    switch (code) {
      case 'lines-missing':
        return { tone, title: __('Teklif edilecek ürünleri ekleyin'), detail: __('Fiyat ve iskonto müşterinin listesinden ve anlaşmasından gelir.'), action: { text: __('Satır ekle'), href: '#lines', primary: true } }
      case 'stock-short':
        return { tone, title: __('{count} satırın stoğu yetmiyor', { count: shortLines }), detail: __('Müşteriye teslim süresi verirken stoğu ve yoldaki malı hesaba katın.'), action: { text: __('Satırlara bak'), href: '#lines' } }
      case 'ready-to-send':
        return {
          tone,
          title: __('Teklif gönderilmeye hazır'),
          detail: c.canEmail ? __('PDF çıktısı e-postayla müşteriye gider, takip günü kendiliğinden planlanır.') : __('Çıktıyı müşteriye iletip gönderildi olarak işaretleyin; takip günü kendiliğinden planlanır.'),
          action: c.canEmail ? { text: __('E-posta ile gönder'), href: '#email', primary: true } : can['sales.quotation.send'] ? { text: __('Gönderildi işaretle'), form: 'act-send', primary: true } : null,
        }
      case 'follow-up-due':
        return { tone, title: __('Müşteriyi arama günü'), detail: last || __('Teklif {date} tarihinde gönderildi, yanıt gelmedi.', { date: day(q.sentAt || q.documentDate) }), action: follow(__('Görüşmeyi yaz'), true) }
      case 'follow-up-planned':
        return { tone, title: __('Müşterinin yanıtı bekleniyor'), detail: [__('Sonraki arama {date}.', { date: dmy(q.followUpDate) }), last].filter(Boolean).join(' '), action: follow(__('Görüşmeyi yaz')) }
      case 'follow-up-missing':
        return { tone, title: __('Takip günü yok'), detail: [__('Müşteriyi ne zaman arayacağınızı yazın, günü gelince hatırlatılır.'), last].filter(Boolean).join(' '), action: follow(__('Takip planla'), true) }
      case 'expires-soon':
        return { tone, title: __('Teklifin süresi doluyor'), detail: __('{date} gününden sonra bu fiyatla sipariş alınamaz.', { date: dmy(q.validUntil) }), action: null }
      case 'expired':
        return { tone, title: __('Teklifin süresi doldu'), detail: __('Müşteri hâlâ ilgileniyorsa yeni sürümünü açıp gönderin.'), action: update ? { text: __('Yeni sürüm aç'), form: 'act-revise', primary: true } : null }
      case 'order-missing':
        return { tone, title: __('Kazanılan teklifin siparişi açılmadı'), detail: __('Sipariş açılmadan mal ayrılmaz ve sevk edilmez.'), action: can['sales.quotation.confirm'] ? { text: __('Siparişe çevir'), href: c.convertHref, primary: true } : null }
    }
  })
}
