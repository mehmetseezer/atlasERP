/**
 * Satış ikinci dilim (Modül Kitapçığı sales, "Durum makinesi · Sipariş" ve iş kuralları 3, 5,
 * 6, 7, 8, 9): onay akışı, kredi kontrolü ve blokesi, sevk ve fatura takibi.
 *
 * Sipariş onayı üç adımlıdır: (1) iskonto üst sınırı ya da base onay kuralı → `pending_approval`,
 * (2) kredi kontrolü → `on_hold`, (3) `confirmed`. Onay verilince ve bloke kaldırılınca akış
 * kaldığı adımdan sürer. Sevk ve fatura miktarları stock ve finance olaylarından gelir; her
 * kaynak belge × satır tek kayıttır, aynı belge yeniden gelirse miktar üzerine yazılır.
 */
import { DomainError, Money, NotFoundError, ValidationError, convertMoney } from '@atlas/kernel'
import { ID, InputReader, defineCommand, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { OrderConfirmedV1, OrderDoneV1, ReleaseSalesOrderHold, type SalesOrderDetailDto } from '../contracts/index.ts'
import {
  creditDecision,
  deliveryOverrun,
  deliveryStatusOf,
  exceedsMaxDiscount,
  invoiceStatusOf,
  lineDiscount,
  qty,
  qtyText,
  type FulfilmentLine,
} from '../domain/fulfilment.ts'
import { parsePercent, percentText } from '../domain/sales.ts'
import { assertStatus, assertVisible } from './documents.ts'
import { LOCAL_CURRENCY, O_FULFIL, O_RELEASE, ORDER_RESOURCE, type SalesDeps } from './deps.ts'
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
})

async function lockOrder(deps: SalesDeps, id: string): Promise<OrderRow> {
  const o = await deps.t.orders.lockForUpdate({ id })
  if (!o) throw new NotFoundError('Sipariş bulunamadı.')
  return o
}

/** Kilitli satırın sürümünü artırır: açık formdaki eski sürümle yapılan kayıt reddedilir. */
const touch = (deps: SalesDeps, ctx: Ctx, o: OrderRow) =>
  deps.t.orders.updateVersioned({ id: o.id }, o.version, { updated_at: ctx.now().toISOString() })

const orderLines = (deps: SalesDeps, id: string) =>
  deps.t.orderLines.find({ document_id: id }, { orderBy: [['sequence', 'asc']] })

async function notifyRep(deps: SalesDeps, ctx: Ctx, o: OrderRow, title: string, body?: string, extra: string[] = []) {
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
  const discounts = productLines(lines).map((l) => lineDiscount([l.discount1, l.discount2, l.discount3]))
  return exceedsMaxDiscount(discounts, max) ? percentText(max!) : undefined
}

/**
 * Taslak siparişi onaya sokar. Onay gerekirse `pending_approval` olur ve false döner; gerekmezse
 * true döner ve kredi adımına geçilir.
 */
async function requestApprovalIfNeeded(deps: SalesDeps, ctx: Ctx, o: OrderRow, lines: readonly OrderLineRow[]) {
  // Onay akışı kullanıcı işlemleri içindir; sistem (entegrasyon, toplu işlem) onaysız geçer.
  if (!ctx.principal?.userId) return true
  const request = (documentType: string) =>
    deps.approvals.request({
      documentType,
      documentId: o.id,
      documentNo: o.number,
      title: `Satış siparişi ${o.number}`,
      amount: o.total_local,
      currency: LOCAL_CURRENCY,
      link: orderLink(o.id),
    })
  const maxDiscount = await discountExceeded(deps, o, lines)
  let opened: { id: string; no: string } | undefined
  let reason = ''
  if (maxDiscount) {
    opened = await request(APPROVAL_DISCOUNT)
    if (!opened)
      throw new ValidationError(
        `Satır iskontosu bu müşterinin üst sınırını (%${maxDiscount}) aşıyor ve "${APPROVAL_DISCOUNT}" belge türü için onay kuralı tanımlı değil. İskontoyu düşürün ya da Sistem yönetimi → Onay kurallarından kural tanımlayın.`,
        []
      )
    reason = `Satır iskontosu müşteri üst sınırını (%${maxDiscount}) aşıyor.`
  } else {
    opened = await request(APPROVAL_ORDER)
    if (opened) reason = 'Tutar onay kuralına takıldı.'
  }
  if (!opened) return true
  await deps.t.orders.update(
    { id: o.id },
    {
      status: 'pending_approval',
      approval_request_id: opened.id,
      approval_reason: reason,
      updated_at: ctx.now().toISOString(),
    }
  )
  await ctx.activity.note(ORDER_RESOURCE, o.id, `Sipariş onaya gönderildi (${opened.no}). ${reason}`)
  ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before: o.status, after: 'pending_approval' } })
  return false
}

/** Kredi limiti yerel para biriminde; dövizse sipariş tarihindeki kurla çevrilir. */
async function creditLimitLocal(deps: SalesDeps, o: OrderRow, limit: string | null, currency: string | null) {
  if (!limit) return null
  const cur = currency || LOCAL_CURRENCY
  if (cur === LOCAL_CURRENCY) return money(limit)
  const rate = await deps.refs.rate(cur, o.document_date)
  if (!rate)
    throw new ValidationError(
      `Müşterinin kredi limiti ${cur} cinsinden ve ${o.document_date} tarihli ${cur} kuru yok; kredi kontrolü yapılamadı.`,
      []
    )
  return convertMoney(Money.parse(limit, cur), rate, LOCAL_CURRENCY)
}

/** Açık siparişler: onaylı ve tamamen faturalanmamış (bu sipariş hariç), yerel para biriminde. */
export async function openOrderExposure(deps: SalesDeps, customerId: string, excludeOrderId?: string) {
  const rows = (await deps.t.orders.find({ customer_id: customerId })).filter(
    (o) => o.status === 'confirmed' && o.invoice_status !== 'full' && o.id !== excludeOrderId
  )
  return {
    amount: rows.reduce((s, o) => s.add(money(o.total_local)), Money.zero(LOCAL_CURRENCY)),
    count: rows.length,
  }
}

/**
 * İş kuralı 5: açık bakiye (finance) + açık siparişler + bu sipariş > limit ise ayara göre uyarır
 * ya da `on_hold` yapar. Bloke olursa false döner.
 */
async function passCreditCheck(deps: SalesDeps, ctx: Ctx, o: OrderRow): Promise<boolean> {
  const settings = await loadSettings(deps)
  const customer = await deps.partners.get(o.customer_id)
  if (!customer) throw new ValidationError('Siparişin carisi bulunamadı.', [])
  if (customer.riskStatus === 'blocked')
    throw new ValidationError(`${customer.name} risk durumu "Bloke"; sipariş onaylanamaz.`, [])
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
    ? `Limit ${trMoney(limit)}, ${balance ? `açık bakiye ${trMoney(money(balance))}, ` : ''}açık siparişler ${trMoney(open.amount)}, bu sipariş ${trMoney(money(o.total_local))}; toplam ${trMoney(decision.total)}.`
    : ''
  if (decision.result === 'hold') {
    const reason = `Kredi limiti ${trMoney(decision.over!)} aşılıyor. ${detail}`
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
    await ctx.activity.note(ORDER_RESOURCE, o.id, `Sipariş kredi blokesine düştü. ${reason}`)
    ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before: o.status, after: 'on_hold' } })
    await notifyRep(deps, ctx, o, 'kredi blokesine düştü', reason, await financeUsers(deps))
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
      `Uyarı: kredi limiti ${trMoney(decision.over!)} aşılıyor; ayar "uyar" olduğu için sipariş onaylandı. ${detail}`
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
      requestedDate: l.requested_date || o.requested_date,
    })),
  })
  ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before, after: finished ? 'done' : 'confirmed' } })
  if (autoDeliver)
    await ctx.activity.note(
      ORDER_RESOURCE,
      o.id,
      finished
        ? 'Stok ve finans modülleri kurulu değil; sipariş onayla birlikte sevk edilmiş sayıldı ve tamamlandı.'
        : 'Stok modülü kurulu değil; sipariş onayla birlikte sevk edilmiş sayıldı.'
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
    date: o.requested_date || ctx.now().toISOString().slice(0, 10),
    lines: products.map((l) => ({ lineId: l.id, variantId: l.variant_id!, qty: l.qty, uomCode: l.uom_code ?? '' })),
  })
  if (r.transferNo) await ctx.activity.note(ORDER_RESOURCE, o.id, `Sevk emri ${r.transferNo} açıldı.`)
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

/** İç komut: base onay olayı sonucunu siparişe işler (yalnızca olay tüketicisi çağırır). */
export const ApplyOrderApproval = defineCommand<
  { requestId: string; documentId: string; decision: 'granted' | 'rejected'; reason?: string },
  void
>('sales.apply-order-approval.v1')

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
async function recompute(deps: SalesDeps, ctx: Ctx, orderId: string): Promise<void> {
  const o = await lockOrder(deps, orderId)
  const [lines, moves, settings] = await Promise.all([
    orderLines(deps, orderId),
    deps.t.moves.find({ order_id: orderId }),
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
    const over = deliveryOverrun(l.qty, delivered, tolerance)
    if (!over.allowed)
      throw new DomainError(
        `${o.number} satır ${l.sequence}: sevk edilen ${delivered}, sipariş ${l.qty}; teslim toleransı (%${settings.delivery_tolerance}) aşılıyor.`
      )
    if (qty(invoiced).compare(qty(l.qty).add(qty(over.over))) > 0)
      throw new DomainError(
        `${o.number} satır ${l.sequence}: faturalanan ${invoiced}, sipariş ${l.qty} miktarını aşıyor.`
      )
    if (over.over !== '0' && delivered !== l.qty_delivered)
      await ctx.activity.note(
        ORDER_RESOURCE,
        o.id,
        `Satır ${l.sequence}: sipariş miktarından ${over.over} fazla sevk edildi (tolerans %${settings.delivery_tolerance}).`
      )
    if (delivered !== l.qty_delivered || invoiced !== l.qty_invoiced)
      await deps.t.orderLines.update({ id: l.id }, { qty_delivered: delivered, qty_invoiced: invoiced })
    updated.push({ ...l, qty_delivered: delivered, qty_invoiced: invoiced })
  }
  const active = productLines(updated).map(asFulfilment)
  const delivery = deliveryStatusOf(active)
  const invoice = invoiceStatusOf(active, o.invoice_policy)
  let status = o.status
  if (o.status === 'confirmed' && delivery === 'full' && invoice === 'full') status = 'done'
  else if (o.status === 'done' && invoice !== 'full' && o.invoice_status === 'full') status = 'confirmed'
  await deps.t.orders.update(
    { id: o.id },
    { status, delivery_status: delivery, invoice_status: invoice, updated_at: ctx.now().toISOString() }
  )
  if (delivery === 'full' && o.delivery_status !== 'full') await notifyRep(deps, ctx, o, 'sevkiyat tamamlandı')
  if (status !== o.status) {
    ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before: o.status, after: status } })
    if (status === 'done') ctx.publish(OrderDoneV1, { orderId: o.id, number: o.number, customerId: o.customer_id })
  }
}

function assertFulfillable(o: OrderRow, what: string) {
  if (o.status !== 'confirmed' && o.status !== 'done')
    throw new DomainError(`${o.number} ${what} işlenemez: sipariş durumu "${o.status}".`)
}

/** Kabul 6: sevki ya da faturası olan siparişi iptal etmeye çalışınca engel olan belgeler. */
export async function cancelBlockers(deps: SalesDeps, orderId: string): Promise<string | undefined> {
  const moves = (await deps.t.moves.find({ order_id: orderId })).filter((m) => !m.is_cancelled && Number(m.qty) > 0)
  const docs = (kind: MoveRow['kind']) => [...new Set(moves.filter((m) => m.kind === kind).map((m) => m.source_no))]
  const deliveries = docs('delivery')
  if (deliveries.length)
    return `Sevki başlamış sipariş iptal edilemez: ${deliveries.join(', ')} sevk belgesi var. Önce sevk iadesi yapın.`
  const invoices = docs('invoice')
  if (invoices.length)
    return `Faturası kesilmiş sipariş iptal edilemez: ${invoices.join(', ')} faturası var. Önce faturayı iptal edin.`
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
      const o = await assertVisible(ctx, await lockOrder(deps, input.id), 'sipariş')
      assertStatus(['on_hold'], o.status, 'Yalnızca kredi blokesindeki siparişin blokesi kaldırılabilir.')
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, {
        credit_check_result: 'released',
        hold_reason: '',
        updated_at: ctx.now().toISOString(),
      })
      await ctx.activity.note(ORDER_RESOURCE, o.id, `Kredi blokesi kaldırıldı: ${input.note}`)
      await markConfirmed(deps, ctx, o.id, o.status)
      await notifyRep(deps, ctx, o, 'kredi blokesi kaldırıldı', input.note)
      return detail(deps, ctx, o.id)
    },
  }

  const approval: CommandHandlerRegistration<
    { requestId: string; documentId: string; decision: 'granted' | 'rejected'; reason?: string },
    void
  > = {
    command: ApplyOrderApproval,
    access: O_FULFIL,
    async handle(input, ctx) {
      const o = await deps.t.orders.lockForUpdate({ id: input.documentId })
      // Başka belgenin ya da eski bir talebin sonucu: yok sayılır.
      if (!o || o.status !== 'pending_approval' || o.approval_request_id !== input.requestId) return
      await touch(deps, ctx, o)
      if (input.decision === 'rejected') {
        await deps.t.orders.update(
          { id: o.id },
          { status: 'draft', approval_request_id: null, updated_at: ctx.now().toISOString() }
        )
        await ctx.activity.note(ORDER_RESOURCE, o.id, `Onay reddedildi: ${input.reason ?? ''}`.trim())
        ctx.audit.resource(ORDER_RESOURCE, o.id, { status: { before: o.status, after: 'draft' } })
        await notifyRep(deps, ctx, o, 'onay reddedildi', input.reason)
        return
      }
      await ctx.activity.note(ORDER_RESOURCE, o.id, 'Onay verildi.')
      if (!(await passCreditCheck(deps, ctx, o))) return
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
      for (const l of input.lines) {
        if (!lineIds.has(l.lineId)) throw new DomainError(`${input.documentNo}: ${o.number} siparişinde olmayan satır.`)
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
        for (const l of lines.filter((x) => x.orderId === orderId)) {
          if (!lineIds.has(l.lineId))
            throw new DomainError(`${input.documentNo}: ${o.number} siparişinde olmayan satır.`)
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
      for (const orderId of new Set(moves.map((m) => m.order_id))) {
        await recompute(deps, ctx, orderId)
        await ctx.activity.note(ORDER_RESOURCE, orderId, `${input.documentNo} faturası iptal edildi.`)
      }
    },
  }

  return [release, approval, delivery, invoice, cancelInvoice]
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
