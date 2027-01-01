/**
 * Satış ikinci dilim (Modül Kitapçığı sales, "Durum makinesi · Sipariş" ve iş kuralları 3, 5,
 * 6, 7, 8, 9): onay akışı, kredi kontrolü ve blokesi, sevk ve fatura takibi.
 *
 * Sipariş onayı üç adımlıdır: (1) iskonto üst sınırı ya da base onay kuralı → `pending_approval`,
 * (2) kredi kontrolü → `on_hold`, (3) `confirmed`. Onay verilince ve bloke kaldırılınca akış
 * kaldığı adımdan sürer. Sevk ve fatura miktarları stock ve finance olaylarından gelir; her
 * kaynak belge × satır tek kayıttır, aynı belge yeniden gelirse miktar üzerine yazılır.
 */
import { DomainError, Money, NotFoundError, ValidationError, convertMoney, divideRounded, __, sourceText } from '@atlas/kernel'
import {
  ID,
  InputReader,
  defineCommand,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  OrderConfirmedV1,
  OrderDoneV1,
  ReleaseSalesOrderHold,
  RequestOrderDelivery,
  CanRequestOrderDelivery,
  type SalesOrderDetailDto,
} from '../contracts/index.ts'
import {
  belowListLimit,
  creditDecision,
  deliveryOverrun,
  deliveryStatusOf,
  effectiveInvoicePolicy,
  exceedsMaxDiscount,
  invoiceLimit,
  invoiceStatusOf,
  lineDiscount,
  qty,
  qtyText,
  uninvoicedShare,
  waivedQty,
  type FulfilmentLine,
} from '../domain/fulfilment.ts'
import { dueDate } from '../domain/progress.ts'
import { parsePercent, percentText } from '../domain/sales.ts'
import { assertStatus, assertVisible, today } from './documents.ts'
import { LOCAL_CURRENCY, O_CONFIRM, O_FULFIL, O_READ, O_RELEASE, ORDER_RESOURCE, type SalesDeps } from './deps.ts'
import type { InboundDelivery, InboundInvoice, InboundInvoiceCancel } from './ports/inbound.ts'
import type { MoveRow, OrderLineRow, OrderRow } from './rows.ts'
import { customerTermsRow, loadSettings } from './setup.ts'

type Ctx = HandlerContext
type Detail = (deps: SalesDeps, ctx: Ctx, id: string) => Promise<SalesOrderDetailDto>

/** Onay motorunda belge türleri: tutar kuralları ve iskonto üst sınırı aşımı ayrı kurallardır. */
export const APPROVAL_ORDER = 'sales.order'
export const APPROVAL_DISCOUNT = 'sales.order-discount'
const SOURCE = 'sales.order'

const orderLink = (id: string) => `/sales/orders/${id}`
const money = (text: string) => Money.parse(text || '0', LOCAL_CURRENCY)
const trMoney = (m: Money) => {
  const [int, frac = '00'] = m.toDecimalString().split('.')
  return `${int!.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${frac.padEnd(2, '0').slice(0, 2)} TL`
}

const productLines = (lines: readonly OrderLineRow[]) => lines.filter((l) => l.type === 'product' && !l.is_optional)
const asFulfilment = (l: OrderLineRow): FulfilmentLine => ({
  qty: l.qty,
  qtyDelivered: l.qty_delivered,
  qtyInvoiced: l.qty_invoiced,
  qtyWaived: l.qty_waived,
})

async function lockOrder(deps: SalesDeps, id: string): Promise<OrderRow> {
  const o = await deps.t.orders.lockForUpdate({ id })
  if (!o) throw new NotFoundError(__('Sipariş bulunamadı.'))
  return o
}

/** Sevk edilmemiş miktarı olan ürün satırları. */
const undelivered = (lines: readonly OrderLineRow[]) =>
  productLines(lines).flatMap((l) => {
    const rest = qty(l.qty).subtract(qty(l.qty_delivered))
    return rest.isNegative() || rest.isZero()
      ? []
      : [{ lineId: l.id, variantId: l.variant_id!, qty: qtyText(rest), uomCode: l.uom_code ?? '' }]
  })

/** Kilitli satırın sürümünü artırır: açık formdaki eski sürümle yapılan kayıt reddedilir. */
const touch = (deps: SalesDeps, ctx: Ctx, o: OrderRow) =>
  deps.t.orders.updateVersioned({ id: o.id }, o.version, { updated_at: ctx.now().toISOString() })

const orderLines = (deps: SalesDeps, id: string) =>
  deps.t.orderLines.find({ document_id: id }, { orderBy: [['sequence', 'asc']] })

export async function notifyRep(deps: SalesDeps, ctx: Ctx, o: OrderRow, title: string, body?: string, extra: string[] = []) {
  const recipients = [...new Set([o.sales_rep_user_id, ...extra].filter((u): u is string => !!u))]
  if (recipients.length === 0) return
  await ctx.notifications.notify(recipients, {
    kind: 'sales.order-status',
    title: `${o.number}: ${title}`,
    ...(body ? { body } : {}),
    link: orderLink(o.id),
    resource: { type: ORDER_RESOURCE, id: o.id },
  })
}

// ---------------------------------------------------------------------------------------------
// Onay ve kredi
// ---------------------------------------------------------------------------------------------

/** İş kuralı 3: en yüksek satır iskontosu müşterinin üst sınırını aşıyor mu? */
async function discountExceeded(deps: SalesDeps, o: OrderRow, lines: readonly OrderLineRow[]) {
  const terms = await customerTermsRow(deps, o.customer_id)
  const max = terms?.max_discount ? parsePercent(terms.max_discount) : undefined
  const priced = productLines(lines).map((l) => ({
    listPrice: l.list_price,
    unitPrice: l.unit_price,
    // İskonto anlaşması önceden kabul edilmiş indirimdir; üst sınır elle verilen iskontoya uygulanır.
    discount: lineDiscount(l.agreement_codes ? [] : [l.discount1, l.discount2, l.discount3]),
  }))
  const exceeded =
    exceedsMaxDiscount(
      priced.map((l) => l.discount),
      max
    ) || priced.some((l) => belowListLimit(l, max))
  return exceeded ? percentText(max!) : undefined
}

const approvalRequest = (deps: SalesDeps, o: OrderRow, documentType: string, requestedBy?: string) =>
  deps.approvals.request({
    documentType,
    documentId: o.id,
    documentNo: o.number,
    title: sourceText('Satış siparişi {number}', { number: o.number }),
    amount: o.total_local,
    currency: LOCAL_CURRENCY,
    link: orderLink(o.id),
    ...(requestedBy ? { requestedBy } : {}),
  })

async function markPending(deps: SalesDeps, ctx: Ctx, o: OrderRow, opened: { id: string; no: string }, reason: string) {
  await deps.t.orders.update(
    { id: o.id },
    {
      status: 'pending_approval',
      approval_request_id: opened.id,
      approval_reason: reason,
      updated_at: ctx.now().toISOString(),
    }
  )
  await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Sipariş onaya gönderildi ({no}). {reason}', { no: opened.no, reason }))
  ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before: o.status, after: 'pending_approval' } })
}

async function backToDraft(deps: SalesDeps, ctx: Ctx, o: OrderRow, note: string) {
  await deps.t.orders.update(
    { id: o.id },
    { status: 'draft', approval_request_id: null, submitted_at: '', submitted_by: null, updated_at: ctx.now().toISOString() }
  )
  await ctx.activity.note(ORDER_RESOURCE, o.id, note)
  ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before: o.status, after: 'draft' } })
}

const AMOUNT_REASON = sourceText('Tutar onay kuralına takıldı.')

/**
 * Taslak siparişi onaya sokar. Onay gerekirse `pending_approval` olur ve false döner; gerekmezse
 * true döner ve kredi adımına geçilir.
 */
async function requestApprovalIfNeeded(deps: SalesDeps, ctx: Ctx, o: OrderRow, lines: readonly OrderLineRow[]) {
  // Onay akışı kullanıcı işlemleri içindir; sistem (entegrasyon, toplu işlem) onaysız geçer.
  if (!ctx.principal?.userId) return true
  const maxDiscount = await discountExceeded(deps, o, lines)
  let opened: { id: string; no: string } | undefined
  let reason = ''
  if (maxDiscount) {
    opened = await approvalRequest(deps, o, APPROVAL_DISCOUNT)
    if (!opened)
      throw new ValidationError(
        __('Satır iskontosu (liste fiyatına göre) bu müşterinin üst sınırını (%{maxDiscount}) aşıyor ve "{APPROVAL_DISCOUNT}" belge türü için onay kuralı tanımlı değil. İskontoyu düşürün ya da Sistem yönetimi → Onay kurallarından kural tanımlayın.', { maxDiscount, APPROVAL_DISCOUNT }),
        []
      )
    reason = __('Satır iskontosu (liste fiyatına göre) müşteri üst sınırını (%{maxDiscount}) aşıyor.', { maxDiscount })
  } else {
    opened = await approvalRequest(deps, o, APPROVAL_ORDER)
    if (opened) reason = AMOUNT_REASON
  }
  if (!opened) return true
  await markPending(deps, ctx, o, opened, reason)
  return false
}

/** Kredi limiti yerel para biriminde; dövizse sipariş tarihindeki kurla çevrilir. */
export async function creditLimitLocal(deps: SalesDeps, o: Pick<OrderRow, 'document_date'>, limit: string | null, currency: string | null) {
  if (!limit) return null
  const cur = currency || LOCAL_CURRENCY
  if (cur === LOCAL_CURRENCY) return money(limit)
  const rate = await deps.refs.rate(cur, o.document_date)
  if (!rate)
    throw new ValidationError(
      __('Müşterinin kredi limiti {cur} cinsinden ve {document_date} tarihli {cur2} kuru yok; kredi kontrolü yapılamadı.', { cur, document_date: o.document_date, cur2: cur }),
      []
    )
  return convertMoney(Money.parse(limit, cur), rate, LOCAL_CURRENCY)
}

async function uninvoicedTotal(deps: SalesDeps, o: OrderRow): Promise<Money> {
  const total = money(o.total_local)
  if (o.invoice_status !== 'partial') return total
  const lines = productLines(await orderLines(deps, o.id))
  const zero = Money.zero(o.currency_code)
  const sums = lines.reduce(
    (s, l) => {
      const lineTotal = Money.parse(l.line_total || '0', o.currency_code)
      return { all: s.all.add(lineTotal), rest: s.rest.add(uninvoicedShare({ ...asFulfilment(l), total: lineTotal })) }
    },
    { all: zero, rest: zero }
  )
  // Yerel tutar siparişin kendi kuruyla sabitlenmiştir; kalan pay aynı oranla bulunur.
  return sums.all.amount > 0
    ? Money.of(
        Number(divideRounded(BigInt(total.amount) * BigInt(sums.rest.amount), BigInt(sums.all.amount), 'half-up')),
        LOCAL_CURRENCY
      )
    : total
}

/**
 * Açık siparişler: onaylı ve tamamen faturalanmamış (bu sipariş hariç), yerel para biriminde. Kısmen
 * faturalanan siparişin yalnızca kalan kısmı sayılır; faturalanan kısım finance bakiyesindedir.
 */
export async function openOrderExposure(deps: SalesDeps, customerId: string, excludeOrderId?: string) {
  const rows = (await deps.t.orders.find({ customer_id: customerId })).filter(
    (o) => o.status === 'confirmed' && o.invoice_status !== 'full' && o.id !== excludeOrderId
  )
  let amount = Money.zero(LOCAL_CURRENCY)
  for (const o of rows) amount = amount.add(await uninvoicedTotal(deps, o))
  return { amount, count: rows.length }
}

/**
 * İş kuralı 5: açık bakiye (finance) + açık siparişler + bu sipariş > limit ise ayara göre uyarır
 * ya da `on_hold` yapar. Bloke olursa false döner.
 */
async function passCreditCheck(deps: SalesDeps, ctx: Ctx, o: OrderRow): Promise<boolean> {
  const settings = await loadSettings(deps)
  const customer = await deps.partners.get(o.customer_id)
  if (!customer) throw new ValidationError(__('Siparişin carisi bulunamadı.'), [])
  if (customer.riskStatus === 'blocked')
    throw new ValidationError(__('{name} risk durumu "Bloke"; sipariş onaylanamaz.', { name: customer.name }), [])
  const limit =
    settings.credit_check === 'off'
      ? null
      : await creditLimitLocal(deps, o, customer.creditLimit, customer.creditLimitCurrency)
  const [open, balance] = await Promise.all([
    openOrderExposure(deps, o.customer_id, o.id),
    deps.finance.partnerBalance(o.customer_id),
  ])
  const exposure = balance ? open.amount.add(money(balance)) : open.amount
  const decision = creditDecision({ mode: settings.credit_check, limit, exposure, order: money(o.total_local) })
  const now = ctx.now().toISOString()
  const detail = limit
    ? sourceText('Limit {limit}, {balance}açık siparişler {amount}, bu sipariş {total_local}; toplam {total}.', { limit: trMoney(limit), balance: balance ? sourceText('açık bakiye {balance}, ', { balance: trMoney(money(balance)) }) : '', amount: trMoney(open.amount), total_local: trMoney(money(o.total_local)), total: trMoney(decision.total) })
    : ''
  if (decision.result === 'hold') {
    const reason = sourceText('Kredi limiti {over} aşılıyor. {detail}', { over: trMoney(decision.over!), detail })
    await deps.t.orders.update(
      { id: o.id },
      {
        status: 'on_hold',
        credit_check_result: 'hold',
        credit_total: decision.total.toDecimalString(),
        hold_reason: reason,
        updated_at: now,
      }
    )
    await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Sipariş kredi blokesine düştü. {reason}', { reason }))
    ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before: o.status, after: 'on_hold' } })
    await notifyRep(deps, ctx, o, sourceText('kredi blokesine düştü'), reason, await financeUsers(deps))
    return false
  }
  await deps.t.orders.update(
    { id: o.id },
    {
      credit_check_result: limit ? decision.result : '',
      credit_total: limit ? decision.total.toDecimalString() : '',
      updated_at: now,
    }
  )
  if (decision.result === 'warn')
    await ctx.activity.note(
      ORDER_RESOURCE,
      o.id,
      sourceText('Uyarı: kredi limiti {over} aşılıyor; ayar "uyar" olduğu için sipariş onaylandı. {detail}', { over: trMoney(decision.over!), detail })
    )
  return true
}

async function financeUsers(deps: SalesDeps): Promise<string[]> {
  try {
    return await deps.partners.financeUsers()
  } catch {
    return []
  }
}

/**
 * Onaylı duruma geçiş ve sonrası (iş kuralı 6 ve "stock kurulu değilse"): olay yayımlanır;
 * stock yoksa ve ayar açıksa sipariş sevk edilmiş sayılır, finance da yoksa tamamlanır.
 */
async function markConfirmed(deps: SalesDeps, ctx: Ctx, id: string, before: string): Promise<void> {
  const o = await lockOrder(deps, id)
  const lines = await orderLines(deps, id)
  const products = productLines(lines)
  const now = ctx.now().toISOString()
  const settings = await loadSettings(deps)
  const autoDeliver = !deps.modules.has('stock') && settings.deliver_without_stock === 1
  if (autoDeliver) for (const l of products) await deps.t.orderLines.update({ id: l.id }, { qty_delivered: l.qty })
  const after = autoDeliver
    ? products.map((l) => ({ ...asFulfilment(l), qtyDelivered: l.qty }))
    : products.map(asFulfilment)
  const finished = autoDeliver && !deps.modules.has('finance')
  await deps.t.orders.update(
    { id },
    {
      status: finished ? 'done' : 'confirmed',
      confirmed_at: o.confirmed_at || now,
      delivery_status: deliveryStatusOf(after),
      invoice_status: invoiceStatusOf(after, o.invoice_policy),
      updated_at: now,
    }
  )
  ctx.publish(OrderConfirmedV1, {
    orderId: o.id,
    number: o.number,
    customerId: o.customer_id,
    currencyCode: o.currency_code,
    total: o.total,
    lines: products.map((l) => ({
      lineId: l.id,
      variantId: l.variant_id!,
      qty: l.qty,
      uomCode: l.uom_code ?? '',
      route: 'stock' as const,
      requestedDate: l.requested_date || dueDate(o),
    })),
  })
  ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before, after: finished ? 'done' : 'confirmed' } })
  if (autoDeliver)
    await ctx.activity.note(
      ORDER_RESOURCE,
      o.id,
      finished
        ? sourceText('Stok ve finans modülleri kurulu değil; sipariş onayla birlikte sevk edilmiş sayıldı ve tamamlandı.')
        : sourceText('Stok modülü kurulu değil; sipariş onayla birlikte sevk edilmiş sayıldı.')
    )
  if (finished) ctx.publish(OrderDoneV1, { orderId: o.id, number: o.number, customerId: o.customer_id })
  if (deps.modules.has('stock')) await requestDelivery(deps, ctx, o, products)
}

/**
 * stock kuruluysa onayla birlikte sevk emri açılır (iş kuralı 6). Stoklu olmayan satırlar
 * (hizmet, sarf) sevk adımı olmadan sevk edilmiş sayılır.
 */
async function requestDelivery(deps: SalesDeps, ctx: Ctx, o: OrderRow, products: readonly OrderLineRow[]) {
  if (!products.length) return
  const r = await deps.stock.deliver({
    orderId: o.id,
    orderNo: o.number,
    customerId: o.customer_id,
    date: dueDate(o) || today(ctx),
    warehouseId: o.warehouse_id,
    lines: products.map((l) => ({ lineId: l.id, variantId: l.variant_id!, qty: l.qty, uomCode: l.uom_code ?? '' })),
  })
  if (r.transferNo) await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Sevk emri {transferNo} açıldı.', { transferNo: r.transferNo }))
  if (!r.skippedLineIds.length) return
  const skipped = new Set(r.skippedLineIds)
  for (const l of products.filter((x) => skipped.has(x.id)))
    await upsertMove(deps, ctx, {
      order_id: o.id,
      order_line_id: l.id,
      kind: 'delivery',
      source_type: 'sales.non-stock',
      source_id: o.id,
      source_no: o.number,
      qty: l.qty,
    })
  await recompute(deps, ctx, o.id)
}

/** ConfirmSalesOrder akışı (orders.ts doğrulamadan sonra çağırır). */
export async function confirmOrder(deps: SalesDeps, ctx: Ctx, o: OrderRow, lines: readonly OrderLineRow[]) {
  if (!(await requestApprovalIfNeeded(deps, ctx, o, lines))) return
  if (!(await passCreditCheck(deps, ctx, o))) return
  await markConfirmed(deps, ctx, o.id, o.status)
}

interface OrderApprovalResult {
  readonly requestId: string
  readonly documentId: string
  readonly decision: 'granted' | 'rejected' | 'withdrawn'
  readonly reason?: string
  readonly documentType?: string
  /** Talebi açan kullanıcı; iskonto onayından sonra tutar onayı onun adına açılır. */
  readonly requestedBy?: string
}

/** İç komut: base onay olayı sonucunu siparişe işler (yalnızca olay tüketicisi çağırır). */
export const ApplyOrderApproval = defineCommand<OrderApprovalResult, void>('sales.apply-order-approval.v1')

/** İç komutlar: stock ve finance olaylarını siparişe işler (yalnızca olay tüketicileri çağırır). */
export const RecordOrderDelivery = defineCommand<InboundDelivery, void>('sales.record-order-delivery.v1')
export const RecordOrderInvoice = defineCommand<InboundInvoice, void>('sales.record-order-invoice.v1')
export const CancelOrderInvoice = defineCommand<InboundInvoiceCancel, void>('sales.cancel-order-invoice.v1')

// ---------------------------------------------------------------------------------------------
// Sevk ve fatura
// ---------------------------------------------------------------------------------------------

/** Kaynak belge × satır kaydını yazar; aynı belge yeniden gelirse miktar üzerine yazılır. */
async function upsertMove(
  deps: SalesDeps,
  ctx: Ctx,
  move: Omit<MoveRow, 'id' | 'company_id' | 'is_cancelled' | 'created_at' | 'updated_at'>
): Promise<void> {
  const now = ctx.now().toISOString()
  const existing = await deps.t.moves.findOne({
    kind: move.kind,
    source_id: move.source_id,
    order_line_id: move.order_line_id,
  })
  if (existing)
    await deps.t.moves.update({ id: existing.id }, { qty: move.qty, source_no: move.source_no, updated_at: now })
  else
    await deps.t.moves.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      ...move,
      is_cancelled: 0,
      created_at: now,
      updated_at: now,
    })
}

/** Satır başına bedeli iade edilecek onaylı iadeler; yerine ürün gönderilenler faturayı değiştirmez. */
export async function creditReturns(deps: SalesDeps, orderId: string): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (const r of await deps.t.returns.find({ order_id: orderId, status: 'confirmed' })) {
    if (r.refund_method !== 'credit_note') continue
    for (const l of await deps.t.returnLines.find({ return_id: r.id }))
      out.set(l.order_line_id, qtyText(qty(out.get(l.order_line_id) ?? '0').add(qty(l.qty))))
  }
  return out
}

/** Belgede aynı sipariş satırı birden çok kez geçebilir (bölünmüş satır): miktarlar toplanır. */
function sumByLine(lines: ReadonlyArray<{ readonly lineId: string; readonly qty: string }>) {
  const sums = new Map<string, string>()
  for (const l of lines) sums.set(l.lineId, qtyText(qty(sums.get(l.lineId) ?? '0').add(qty(l.qty))))
  return [...sums].map(([lineId, total]) => ({ lineId, qty: total }))
}

async function upsertCredit(
  deps: SalesDeps,
  ctx: Ctx,
  orderId: string,
  lineId: string,
  source: { readonly documentId: string; readonly documentNo: string },
  amount: string
) {
  const now = ctx.now().toISOString()
  const existing = await deps.t.credits.findOne({ source_id: source.documentId, order_line_id: lineId })
  if (existing) await deps.t.credits.update({ id: existing.id }, { qty: amount, updated_at: now })
  else
    await deps.t.credits.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      order_id: orderId,
      order_line_id: lineId,
      source_id: source.documentId,
      source_no: source.documentNo,
      qty: amount,
      is_cancelled: 0,
      created_at: now,
      updated_at: now,
    })
}

const sumMoves = (moves: readonly MoveRow[], lineId: string, kind: MoveRow['kind']) =>
  qtyText(
    moves
      .filter((m) => m.order_line_id === lineId && m.kind === kind && !m.is_cancelled)
      .reduce((s, m) => s.add(qty(m.qty)), qty('0'))
  )

/**
 * Sipariş satırlarının sevk ve fatura miktarlarını hareketlerden yeniden hesaplar, durumları
 * günceller; teslim ve fatura tamamsa sipariş tamamlanır (`done`), fatura iptaliyle geri açılır.
 */
export async function recompute(deps: SalesDeps, ctx: Ctx, orderId: string): Promise<void> {
  const o = await lockOrder(deps, orderId)
  const [lines, moves, credits, returned, settings] = await Promise.all([
    orderLines(deps, orderId),
    deps.t.moves.find({ order_id: orderId }),
    deps.t.credits.find({ order_id: orderId, is_cancelled: 0 }),
    creditReturns(deps, orderId),
    loadSettings(deps),
  ])
  await touch(deps, ctx, o)
  const tolerance = parsePercent(settings.delivery_tolerance) ?? parsePercent('0')!
  const updated: OrderLineRow[] = []
  for (const l of lines) {
    if (l.type !== 'product') continue
    // Stok kurulu değilken onayda sevk edilmiş sayılan satırın sevk hareketi yoktur: miktar korunur.
    const delivered = moves.some((m) => m.order_line_id === l.id && m.kind === 'delivery')
      ? sumMoves(moves, l.id, 'delivery')
      : l.qty_delivered
    const invoiced = sumMoves(moves, l.id, 'invoice')
    const credited = credits.filter((c) => c.order_line_id === l.id).reduce((s, c) => s.add(qty(c.qty)), qty('0'))
    const waived = waivedQty(returned.get(l.id) ?? '0', qtyText(credited))
    const over = deliveryOverrun(l.qty, delivered, tolerance)
    if (!over.allowed)
      throw new DomainError(
        __('{number} satır {sequence}: sevk edilen {delivered}, sipariş {qty}; teslim toleransı (%{delivery_tolerance}) aşılıyor.', { number: o.number, sequence: l.sequence, delivered, qty: l.qty, delivery_tolerance: settings.delivery_tolerance })
      )
    if (qty(invoiced).compare(qty(l.qty).add(qty(over.over))) > 0)
      // Fatura kesinleşmiştir: miktar yazılır, fazlalık iz bırakır (kesinleşmeden önce denetlenir).
      if (invoiced !== l.qty_invoiced)
        await ctx.activity.note(
          ORDER_RESOURCE,
          o.id,
          sourceText('Uyarı: satır {sequence} faturalanan {invoiced}, sipariş {qty} miktarını aşıyor.', { sequence: l.sequence, invoiced, qty: l.qty })
        )
    if (over.over !== '0' && delivered !== l.qty_delivered)
      await ctx.activity.note(
        ORDER_RESOURCE,
        o.id,
        sourceText('Satır {sequence}: sipariş miktarından {over} fazla sevk edildi (tolerans %{delivery_tolerance}).', { sequence: l.sequence, over: over.over, delivery_tolerance: settings.delivery_tolerance })
      )
    if (delivered !== l.qty_delivered || invoiced !== l.qty_invoiced || waived !== l.qty_waived)
      await deps.t.orderLines.update(
        { id: l.id },
        { qty_delivered: delivered, qty_invoiced: invoiced, qty_waived: waived }
      )
    updated.push({ ...l, qty_delivered: delivered, qty_invoiced: invoiced, qty_waived: waived })
  }
  const active = productLines(updated).map(asFulfilment)
  const delivery = deliveryStatusOf(active)
  const invoice = invoiceStatusOf(active, o.invoice_policy)
  let status = o.status
  // finance kurulu değilse fatura beklenmez (kitapçık "Bağımlılıklar").
  const billed = invoice === 'full' || !deps.modules.has('finance')
  if (o.status === 'confirmed' && delivery === 'full' && billed) status = 'done'
  else if (o.status === 'done' && invoice !== 'full' && o.invoice_status === 'full') status = 'confirmed'
  await deps.t.orders.update(
    { id: o.id },
    { status, delivery_status: delivery, invoice_status: invoice, updated_at: ctx.now().toISOString() }
  )
  if (delivery === 'full' && o.delivery_status !== 'full') await notifyRep(deps, ctx, o, sourceText('sevkiyat tamamlandı'))
  if (status !== o.status) {
    ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before: o.status, after: status } })
    if (status === 'done') ctx.publish(OrderDoneV1, { orderId: o.id, number: o.number, customerId: o.customer_id })
  }
}

/**
 * finance satış faturasını kesinleştirmeden önce sorar (iş kuralı 8): sipariş satırının
 * faturalanabilir miktarı aşılıyorsa engel metni döner.
 */
export async function invoicePostBlocker(
  t: Pick<SalesDeps['t'], 'orders' | 'orderLines'>,
  lines: ReadonlyArray<{ orderId: string; lineId: string; qty: string; invoicedQty: string }>
): Promise<string | undefined> {
  for (const l of lines) {
    const o = await t.orders.findOne({ id: l.orderId })
    const line = await t.orderLines.findOne({ id: l.lineId })
    if (!o || !line || line.document_id !== o.id) return __('Faturanın bağlı olduğu sipariş satırı bulunamadı.')
    if (o.status !== 'confirmed' && o.status !== 'done')
      return __('{number} siparişi onaylı değil; faturası kesinleştirilemez.', { number: o.number })
    const policy = effectiveInvoicePolicy(o.status, o.invoice_policy)
    const limit = invoiceLimit(asFulfilment(line), policy)
    if (qty(l.invoicedQty).add(qty(l.qty)).compare(limit) > 0)
      return __('{number} satır {sequence}: faturalanabilir miktar {limit} ({policy}), daha önce faturalanan {invoicedQty}, bu faturada {qty}.', { number: o.number, sequence: line.sequence, limit: qtyText(limit), policy: policy === 'delivered' ? __('sevk edilen') : __('sipariş edilen'), invoicedQty: qtyText(qty(l.invoicedQty)), qty: qtyText(qty(l.qty)) })
  }
  return undefined
}

function assertFulfillable(o: OrderRow, what: string) {
  if (o.status !== 'confirmed' && o.status !== 'done')
    throw new DomainError(__('{number} {what} işlenemez: sipariş durumu "{status}".', { number: o.number, what, status: o.status }))
}

/** Kabul 6: sevki ya da faturası olan siparişi iptal etmeye çalışınca engel olan belgeler. */
export async function cancelBlockers(deps: SalesDeps, orderId: string): Promise<string | undefined> {
  const moves = (await deps.t.moves.find({ order_id: orderId })).filter((m) => !m.is_cancelled && Number(m.qty) > 0)
  const docs = (kind: MoveRow['kind']) => [...new Set(moves.filter((m) => m.kind === kind).map((m) => m.source_no))]
  const deliveries = docs('delivery')
  if (deliveries.length)
    return __('Sevki başlamış sipariş iptal edilemez: {deliveries} sevk belgesi var. Önce sevk iadesi yapın.', { deliveries: deliveries.join(', ') })
  const invoices = docs('invoice')
  if (invoices.length)
    return __('Faturası kesilmiş sipariş iptal edilemez: {invoices} faturası var. Önce faturayı iptal edin.', { invoices: invoices.join(', ') })
  return undefined
}

export function fulfilmentCommandHandlers(deps: SalesDeps, detail: Detail) {
  const release: CommandHandlerRegistration<{ id: string; version: number; note: string }, SalesOrderDetailDto> = {
    command: ReleaseSalesOrderHold,
    access: O_RELEASE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const note = r.text('note', { required: true, max: 500 }) ?? ''
      r.done()
      return { id, version, note }
    },
    async handle(input, ctx) {
      const o = await assertVisible(ctx, deps.t, await lockOrder(deps, input.id), __('sipariş'))
      assertStatus(['on_hold'], o.status, __('Yalnızca kredi blokesindeki siparişin blokesi kaldırılabilir.'))
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, {
        credit_check_result: 'released',
        hold_reason: '',
        updated_at: ctx.now().toISOString(),
      })
      await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Kredi blokesi kaldırıldı: {note}', { note: input.note }))
      await markConfirmed(deps, ctx, o.id, o.status)
      await notifyRep(deps, ctx, o, sourceText('kredi blokesi kaldırıldı'), input.note)
      return detail(deps, ctx, o.id)
    },
  }

  const approval: CommandHandlerRegistration<OrderApprovalResult, void> = {
    command: ApplyOrderApproval,
    access: O_FULFIL,
    async handle(input, ctx) {
      const o = await deps.t.orders.lockForUpdate({ id: input.documentId })
      // Başka belgenin ya da eski bir talebin sonucu: yok sayılır.
      if (!o || o.status !== 'pending_approval' || o.approval_request_id !== input.requestId) return
      await touch(deps, ctx, o)
      if (input.decision === 'withdrawn') {
        await backToDraft(deps, ctx, o, sourceText('Onay talebi geri çekildi; sipariş taslağa döndü. {reason}', { reason: input.reason ?? '' }).trim())
        return
      }
      if (input.decision === 'rejected') {
        await backToDraft(deps, ctx, o, sourceText('Onay reddedildi: {reason}', { reason: input.reason ?? '' }).trim())
        await notifyRep(deps, ctx, o, 'onay reddedildi', input.reason)
        return
      }
      await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Onay verildi.'))
      // Onaydan sonraki engel (tutar onayında onaylayan yok, bloke cari, eksik kur) siparişi onayda
      // kilitlemez: taslağa döner ve temsilci uyarılır.
      try {
        if (input.documentType === APPROVAL_DISCOUNT && input.requestedBy) {
          const opened = await approvalRequest(deps, o, APPROVAL_ORDER, input.requestedBy)
          if (opened) {
            await markPending(deps, ctx, o, opened, AMOUNT_REASON)
            return
          }
        }
        if (!(await passCreditCheck(deps, ctx, o))) return
      } catch (error) {
        if (!(error instanceof DomainError || error instanceof ValidationError)) throw error
        await backToDraft(deps, ctx, o, sourceText('Onay verildi ama sipariş onaylanamadı: {message}', { message: error.message }))
        await notifyRep(deps, ctx, o, sourceText('onaylanamadı, taslağa döndü'), error.message)
        return
      }
      await markConfirmed(deps, ctx, o.id, o.status)
    },
  }

  const delivery: CommandHandlerRegistration<InboundDelivery, void> = {
    command: RecordOrderDelivery,
    access: O_FULFIL,
    async handle(input, ctx) {
      if (input.sourceType !== SOURCE) return
      const o = await lockOrder(deps, input.orderId)
      assertFulfillable(o, `sevk belgesi ${input.documentNo}`)
      const lineIds = new Set((await orderLines(deps, o.id)).map((l) => l.id))
      for (const l of sumByLine(input.lines)) {
        if (!lineIds.has(l.lineId)) throw new DomainError(__('{documentNo}: {number} siparişinde olmayan satır.', { documentNo: input.documentNo, number: o.number }))
        await upsertMove(deps, ctx, {
          order_id: o.id,
          order_line_id: l.lineId,
          kind: 'delivery',
          source_type: 'stock.delivery',
          source_id: input.documentId,
          source_no: input.documentNo,
          qty: l.qty,
        })
      }
      await recompute(deps, ctx, o.id)
    },
  }

  const invoice: CommandHandlerRegistration<InboundInvoice, void> = {
    command: RecordOrderInvoice,
    access: O_FULFIL,
    async handle(input, ctx) {
      const lines = input.lines.filter((l) => l.sourceType === SOURCE)
      const orders = [...new Set(lines.map((l) => l.orderId))]
      for (const orderId of orders) {
        const o = await lockOrder(deps, orderId)
        assertFulfillable(o, `fatura ${input.documentNo}`)
        const lineIds = new Set((await orderLines(deps, o.id)).map((l) => l.id))
        for (const l of sumByLine(lines.filter((x) => x.orderId === orderId))) {
          if (!lineIds.has(l.lineId))
            throw new DomainError(__('{documentNo}: {number} siparişinde olmayan satır.', { documentNo: input.documentNo, number: o.number }))
          if (input.isReturn) {
            await upsertCredit(deps, ctx, o.id, l.lineId, input, l.qty)
            continue
          }
          await upsertMove(deps, ctx, {
            order_id: o.id,
            order_line_id: l.lineId,
            kind: 'invoice',
            source_type: 'finance.invoice',
            source_id: input.documentId,
            source_no: input.documentNo,
            qty: l.qty,
          })
        }
        await recompute(deps, ctx, o.id)
      }
    },
  }

  const cancelInvoice: CommandHandlerRegistration<InboundInvoiceCancel, void> = {
    command: CancelOrderInvoice,
    access: O_FULFIL,
    async handle(input, ctx) {
      const moves = await deps.t.moves.find({ kind: 'invoice', source_id: input.documentId })
      const now = ctx.now().toISOString()
      for (const m of moves) await deps.t.moves.update({ id: m.id }, { is_cancelled: 1, updated_at: now })
      const credits = await deps.t.credits.find({ source_id: input.documentId })
      for (const c of credits) await deps.t.credits.update({ id: c.id }, { is_cancelled: 1, updated_at: now })
      for (const orderId of new Set([...moves, ...credits].map((m) => m.order_id))) {
        await recompute(deps, ctx, orderId)
        await ctx.activity.note(ORDER_RESOURCE, orderId, sourceText('{documentNo} faturası iptal edildi.', { documentNo: input.documentNo }))
      }
    },
  }

  const deliver: CommandHandlerRegistration<{ id: string; version: number }, SalesOrderDetailDto> = {
    command: RequestOrderDelivery,
    access: O_CONFIRM,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id, version }
    },
    async handle(input, ctx) {
      const o = await assertVisible(ctx, deps.t, await lockOrder(deps, input.id), __('sipariş'))
      assertStatus(['confirmed'], o.status, __('Yalnızca onaylı sipariş için sevk emri açılır.'))
      if (!deps.modules.has('stock')) throw new DomainError(__('Stok modülü kurulu değil; sevk emri açılamaz.'))
      const rest = undelivered(await orderLines(deps, o.id))
      if (!rest.length) throw new DomainError(__('Sevk edilecek miktar kalmadı.'))
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, { updated_at: ctx.now().toISOString() })
      const r = await deps.stock.deliver({
        orderId: o.id,
        orderNo: o.number,
        customerId: o.customer_id,
        date: dueDate(o) > today(ctx) ? dueDate(o) : today(ctx),
        warehouseId: o.warehouse_id,
        remainder: true,
        lines: rest,
      })
      if (r.existing) throw new DomainError(__('Siparişin açık sevk emri var ({transferNo}).', { transferNo: r.transferNo }))
      if (r.transferNo)
        await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Kalan miktar için sevk emri {transferNo} açıldı.', { transferNo: r.transferNo }))
      return detail(deps, ctx, o.id)
    },
  }

  return [release, approval, deliver, delivery, invoice, cancelInvoice]
}

export function fulfilmentQueryHandlers(deps: SalesDeps) {
  const canDeliver: QueryHandlerRegistration<{ id: string }, boolean> = {
    query: CanRequestOrderDelivery,
    access: O_READ,
    async handle(input, ctx) {
      const row = await deps.t.orders.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Sipariş bulunamadı.'))
      const o = await assertVisible(ctx, deps.t, row, __('sipariş'))
      if (o.status !== 'confirmed' || !deps.modules.has('stock')) return false
      if (!undelivered(await orderLines(deps, o.id)).length) return false
      return (await deps.stock.hasOpenDelivery(o.id)) === false
    },
  }
  return [canDeliver]
}

export const toMoveDto = (m: MoveRow) => ({
  kind: m.kind,
  sourceType: m.source_type,
  sourceId: m.source_id,
  sourceNo: m.source_no,
  lineId: m.order_line_id,
  qty: m.qty,
  cancelled: m.is_cancelled === 1,
  at: m.updated_at,
})
