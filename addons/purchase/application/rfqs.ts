/**
 * Teklif isteği (Modül Kitapçığı 15.5 "RFQ", 15.6 iş kuralı 3): taslak → gönderildi → teklifler
 * alındı → kazanan seçildi (taslak sipariş açılır) · iptal. Karşılaştırma tablosu birim fiyatı
 * yerel paraya çevirir, teslim süresi ve ödeme koşulunu yan yana gösterir; en düşük vurgulanır ama
 * seçim kullanıcıdadır ve en düşük seçilmediyse gerekçe ister.
 */
import { AuthorizationError, DomainError, Money, NotFoundError, Quantity, ValidationError, convertMoney, __, sourceText, translated } from '@atlas/kernel'
import {
  ID,
  InputReader,
  readPageRequest,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type InputIssue,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  AwardRfq,
  CancelRfq,
  CreateRfq,
  GetRfq,
  GetRfqComparison,
  ListRfqs,
  SaveBid,
  SendRfq,
  UpdateRfq,
  PageRfqs,
  type AwardRfqInput,
  type BidInput,
  type RfqComparisonDto,
  type RfqDetailDto,
  type RfqDto,
  type RfqInput,
} from '../contracts/index.ts'
import { computePurchaseLine, netUnitPrice, normalizeQty, parsePercent, percentText, qty } from '../domain/purchase.ts'
import { DATE, LOCAL_CURRENCY, SP_MANAGE, today, type PurchaseDeps } from './deps.ts'
import { PRICE, QTY } from './lines.ts'
import { createOrder } from './orders.ts'
import { REQUISITION_RESOURCE, refreshProgress } from './requisitions.ts'
import type { BidLineRow, BidRow, OrderLineRow, RfqLineRow, RfqRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { supplierNames, variantNames, orderSearch } from './supplier-prices.ts'

type Ctx = HandlerContext
type Names = ReadonlyMap<string, { code: string; name: string }>

export const RFQ_SEQUENCE = translated({
  code: 'purchase.rfq',
  pattern: 'TI-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Teklif isteği',
} as const)
export const RFQ_RESOURCE = 'purchase.rfq'
export const RFQ_READ = { permission: 'purchase.rfq.read' } as const
export const RFQ_CREATE = { permission: 'purchase.rfq.create' } as const
const RFQ_AWARD = { permission: 'purchase.rfq.award' } as const
const ZERO = parsePercent('0')!
const dot = (v: string) => v.replace(',', '.')
export const ids = (json: string): string[] => {
  const v = JSON.parse(json || '[]') as unknown
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}

// --- Okuma -------------------------------------------------------------------------------------

export async function loadRfq(deps: PurchaseDeps, id: string, lock = false): Promise<RfqRow> {
  const row = lock ? await deps.t.rfqs.lockForUpdate({ id }) : await deps.t.rfqs.findOne({ id })
  if (!row) throw new NotFoundError(__('Teklif isteği bulunamadı.'))
  return row
}

const rfqLines = (deps: PurchaseDeps, id: string) =>
  deps.t.rfqLines.find({ rfq_id: id }, { orderBy: [['sequence', 'asc']] })

function toRfq(r: RfqRow, suppliers: Names, bidCount: number, orderNo: string): RfqDto {
  const supplierIds = ids(r.supplier_ids)
  return {
    id: r.id,
    number: r.number,
    status: r.status,
    supplierIds,
    supplierNames: supplierIds.map((s) => suppliers.get(s)?.name ?? ''),
    deadline: r.deadline,
    currencyCode: r.currency_code,
    termsText: r.terms_text,
    estimatedTotal: r.estimated_total,
    buyerUserId: r.buyer_user_id,
    winnerBidId: r.winner_bid_id,
    awardReason: r.award_reason,
    orderId: r.order_id,
    sentAt: r.sent_at,
    orderNo,
    bidCount,
    version: r.version,
    createdAt: r.created_at,
  }
}

export async function rfqDetail(deps: PurchaseDeps, id: string): Promise<RfqDetailDto> {
  const r = await loadRfq(deps, id)
  const [lines, bids, suppliers, variants] = await Promise.all([
    rfqLines(deps, id),
    deps.t.bids.find({ rfq_id: id }, { orderBy: [['received_at', 'asc']] }),
    supplierNames(deps),
    variantNames(deps),
  ])
  const bidLines = new Map<string, BidLineRow[]>()
  for (const b of bids) bidLines.set(b.id, await deps.t.bidLines.find({ bid_id: b.id }))
  const orders = await deps.t.orders.find({ rfq_id: id }, { orderBy: [['created_at', 'asc']] })
  return {
    ...toRfq(r, suppliers, bids.length, orders.map((o) => o.number).join(', ')),
    orders: orders.map((o) => ({ id: o.id, number: o.number, status: o.status, supplierName: suppliers.get(o.supplier_id)?.name ?? '' })),
    mailedSupplierIds: ids(r.mailed_supplier_ids),
    lines: lines.map((l) => ({
      id: l.id,
      sequence: l.sequence,
      variantId: l.variant_id,
      variantCode: variants.get(l.variant_id)?.code ?? '',
      description: l.description,
      qty: l.qty,
      uomCode: l.uom_code,
      estimatedPrice: l.estimated_price,
      requisitionLineIds: ids(l.requisition_line_ids),
    })),
    bids: bids.map((b) => ({
      id: b.id,
      supplierId: b.supplier_id,
      supplierName: suppliers.get(b.supplier_id)?.name ?? '',
      receivedAt: b.received_at,
      validUntil: b.valid_until,
      currencyCode: b.currency_code,
      paymentTermId: b.payment_term_id,
      leadDays: b.lead_days,
      notes: b.notes,
      isWinner: b.is_winner === 1,
      lines: (bidLines.get(b.id) ?? []).map((l) => ({
        rfqLineId: l.rfq_line_id,
        unitPrice: l.unit_price,
        discount: l.discount,
        qtyOffered: l.qty_offered,
        leadDays: l.lead_days,
        isAwarded: l.is_awarded === 1,
      })),
    })),
  }
}

/** Karşılaştırma (iş kuralı 3): teklif para birimindeki net birim fiyat bugünkü kurla TL'ye çevrilir. */
async function compare(deps: PurchaseDeps, ctx: Ctx, id: string): Promise<RfqComparisonDto> {
  const d = await rfqDetail(deps, id)
  const date = today(ctx)
  const terms = new Map((await deps.refs.paymentTerms()).map((t) => [t.id, t.name]))
  const rates = new Map<string, string>()
  for (const c of new Set(d.bids.map((b) => b.currencyCode)))
    rates.set(c, c === LOCAL_CURRENCY ? '1.000000' : ((await deps.refs.rate(c, date)) ?? ''))
  const local = (amount: Money, currency: string) => {
    const rate = rates.get(currency) ?? ''
    if (currency === LOCAL_CURRENCY) return amount
    return rate ? convertMoney(amount, rate, LOCAL_CURRENCY) : undefined
  }
  const offers = new Map<
    string,
    Array<{ bidId: string; unitPrice: string; unitPriceLocal: string; qtyOffered: string; leadDays: number | null }>
  >()
  const bids = d.bids.map((b) => {
    let total = Money.zero(b.currencyCode)
    let totalLocal: Money | undefined = Money.zero(LOCAL_CURRENCY)
    for (const l of b.lines) {
      const line = d.lines.find((x) => x.id === l.rfqLineId)
      if (!line) continue
      const net = computePurchaseLine({
        qty: l.qtyOffered,
        unitPrice: l.unitPrice,
        currency: b.currencyCode,
        discount: parsePercent(l.discount) ?? ZERO,
        taxRate: ZERO,
        withholding: ZERO,
      }).net
      total = total.add(net)
      const ln = local(net, b.currencyCode)
      totalLocal = ln && totalLocal ? totalLocal.add(ln) : undefined
      offers.set(line.id, [
        ...(offers.get(line.id) ?? []),
        {
          bidId: b.id,
          unitPrice: netUnitPrice(net.toDecimalString(), l.qtyOffered),
          unitPriceLocal: ln ? netUnitPrice(ln.toDecimalString(), l.qtyOffered) : '',
          qtyOffered: l.qtyOffered,
          leadDays: l.leadDays ?? b.leadDays,
        },
      ])
    }
    const complete = d.lines.every((line) =>
      b.lines.some((l) => l.rfqLineId === line.id && qty(l.qtyOffered).compare(qty(line.qty)) >= 0)
    )
    return {
      bidId: b.id,
      supplierId: b.supplierId,
      supplierName: b.supplierName,
      currencyCode: b.currencyCode,
      rate: rates.get(b.currencyCode) ?? '',
      total: total.toDecimalString(),
      totalLocal: totalLocal ? totalLocal.toDecimalString() : '',
      totalLocalMoney: totalLocal,
      paymentTermName: b.paymentTermId ? (terms.get(b.paymentTermId) ?? '') : '',
      leadDays: b.leadDays,
      complete,
      isWinner: b.isWinner,
    }
  })
  // En düşük: bütün satırlara teklif veren ve kuru olan teklifler arasında yerel toplamı en düşük.
  const candidates = bids.filter((b) => b.complete && b.totalLocalMoney)
  const pool = candidates.length ? candidates : bids.filter((b) => b.totalLocalMoney)
  const lowest = pool.reduce<(typeof bids)[number] | undefined>(
    (best, b) => (!best || b.totalLocalMoney!.compare(best.totalLocalMoney!) < 0 ? b : best),
    undefined
  )
  const priceOf = (v: string) => Quantity.parse(v, 'price', 4)
  return {
    rfqId: d.id,
    date,
    lines: d.lines.map((line) => {
      const list = offers.get(line.id) ?? []
      const cheapest = list
        .filter((o) => o.unitPriceLocal)
        .reduce<(typeof list)[number] | undefined>(
          (best, o) => (!best || priceOf(o.unitPriceLocal).compare(priceOf(best.unitPriceLocal)) < 0 ? o : best),
          undefined
        )
      return {
        rfqLineId: line.id,
        description: line.description,
        qty: line.qty,
        uomCode: line.uomCode,
        lowestBidId: cheapest?.bidId ?? null,
        offers: list,
      }
    }),
    bids: bids.map(({ totalLocalMoney: _m, ...b }) => ({ ...b, lowest: b.bidId === lowest?.bidId })),
    lowestBidId: lowest?.bidId ?? null,
  }
}

// --- Girdi -------------------------------------------------------------------------------------

function readRfq(input: unknown, withRef: boolean): RfqInput & { id?: string; version?: number } {
  const r = new InputReader(input)
  const out: Record<string, unknown> = {}
  if (withRef) {
    out.id = r.text('id', { required: true, pattern: ID }) ?? ''
    out.version = r.int('version', { required: true, min: 1 }) ?? 0
  }
  const suppliers = (input as { supplierIds?: unknown } | null)?.supplierIds
  if (!Array.isArray(suppliers) || suppliers.some((s) => typeof s !== 'string' || !ID.test(s)))
    r.issues.push({ path: 'supplierIds', message: __('tedarikçi kimlikleri dizisi olmalı') })
  else out.supplierIds = [...new Set(suppliers as string[])]
  const deadline = r.text('deadline', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
  if (deadline) out.deadline = deadline
  const currency = r.text('currencyCode', { pattern: /^[A-Z]{3}$/ })
  if (currency) out.currencyCode = currency
  const terms = r.text('termsText', { max: 2000 })
  if (terms) out.termsText = terms
  const raw = (input as { lines?: unknown } | null)?.lines
  const lines: Array<Record<string, unknown>> = []
  if (!Array.isArray(raw)) r.issues.push({ path: 'lines', message: __('dizi olmalı') })
  else
    for (const [i, item] of raw.entries()) {
      const l = new InputReader(item)
      const line: Record<string, unknown> = {
        variantId: l.text('variantId', { required: true, pattern: ID }) ?? '',
        qty: l.text('qty', { required: true, pattern: QTY, patternMessage: __('en çok 3 ondalıklı pozitif sayı') }) ?? '',
      }
      const uom = l.text('uomCode', { max: 10 })
      if (uom) line.uomCode = uom
      const desc = l.text('description', { max: 300 })
      if (desc) line.description = desc
      const est = l.text('estimatedPrice', { pattern: PRICE, patternMessage: __('en çok 4 ondalıklı sayı') })
      if (est) line.estimatedPrice = est
      const req = (item as { requisitionLineIds?: unknown } | null)?.requisitionLineIds
      if (Array.isArray(req))
        line.requisitionLineIds = req.filter((x): x is string => typeof x === 'string' && ID.test(x))
      r.absorb(`lines.${i}`, l)
      lines.push(line)
    }
  out.lines = lines
  r.done()
  return out as unknown as RfqInput & { id?: string; version?: number }
}

const ref = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const version = r.int('version', { required: true, min: 1 }) ?? 0
  r.done()
  return { id, version }
}

async function buildRfq(deps: PurchaseDeps, input: RfqInput) {
  const issues: InputIssue[] = []
  const suppliers = new Map((await deps.partners.suppliers()).map((s) => [s.id, s]))
  for (const [i, s] of input.supplierIds.entries())
    if (!suppliers.has(s)) issues.push({ path: `supplierIds.${i}`, message: __('tedarikçi bulunamadı') })
  if (!input.supplierIds.length) issues.push({ path: 'supplierIds', message: __('en az bir tedarikçi seçin') })
  const variants = new Map((await deps.products.variants()).map((v) => [v.id, v]))
  const currency = input.currencyCode ?? LOCAL_CURRENCY
  if (!(await deps.refs.currencies()).includes(currency))
    issues.push({ path: 'currencyCode', message: __('para birimi tanımlı değil') })
  let total = Money.zero(LOCAL_CURRENCY)
  const lines: Array<Omit<RfqLineRow, 'id' | 'company_id' | 'rfq_id'>> = []
  for (const [i, l] of input.lines.entries()) {
    const v = variants.get(l.variantId)
    if (!v) {
      issues.push({ path: `lines.${i}.variantId`, message: __('ürün bulunamadı') })
      continue
    }
    const q = dot(l.qty)
    if (qty(q).isZero()) issues.push({ path: `lines.${i}.qty`, message: __('sıfırdan büyük olmalı') })
    const p = await deps.products.purchasable(v.id)
    if (!p.purchasable) issues.push({ path: `lines.${i}.variantId`, message: p.reason || __('ürün satın almaya kapalı') })
    const est = l.estimatedPrice ? dot(l.estimatedPrice) : ''
    if (est && !qty(q).isZero())
      total = total.add(
        computePurchaseLine({
          qty: q,
          unitPrice: est,
          currency: LOCAL_CURRENCY,
          discount: ZERO,
          taxRate: ZERO,
          withholding: ZERO,
        }).net
      )
    lines.push({
      sequence: (i + 1) * 10,
      variant_id: v.id,
      description: l.description || v.name,
      qty: normalizeQty(q),
      uom_code: l.uomCode ?? p.purchaseUomCode,
      estimated_price: est,
      requisition_line_ids: JSON.stringify(l.requisitionLineIds ?? []),
    })
  }
  if (!input.lines.length) issues.push({ path: 'lines', message: __('en az bir satır gerekli') })
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
  return { lines, total: total.toDecimalString(), currency }
}

async function writeLines(
  deps: PurchaseDeps,
  ctx: Ctx,
  id: string,
  lines: Awaited<ReturnType<typeof buildRfq>>['lines']
) {
  await deps.t.rfqLines.delete({ rfq_id: id })
  for (const l of lines) await deps.t.rfqLines.insert({ ...l, id: ctx.newId(), company_id: ctx.companyId!, rfq_id: id })
}

/** Talep satırları teklif isteğine bağlanır: talepte "teklif toplanıyor" görünür, satın alınacaklarda sıradan çıkar. */
async function linkRequisitions(deps: PurchaseDeps, id: string) {
  for (const l of await rfqLines(deps, id)) for (const rl of ids(l.requisition_line_ids)) await deps.t.requisitionLines.update({ id: rl }, { rfq_line_id: l.id })
}
async function releaseRequisitions(deps: PurchaseDeps, id: string) {
  for (const l of await rfqLines(deps, id)) for (const rl of await deps.t.requisitionLines.find({ rfq_line_id: l.id })) await deps.t.requisitionLines.update({ id: rl.id }, { rfq_line_id: null })
}

/** Taslağı gönderildi yapar; eşiği aşan istekte en az tedarikçi sayısı aranır. */
export async function markRfqSent(deps: PurchaseDeps, ctx: Ctx, id: string, version: number): Promise<void> {
  const r = await loadRfq(deps, id, true)
  if (r.status !== 'draft') throw new DomainError(__('Yalnızca taslak teklif isteği gönderilebilir.'))
  const settings = await loadSettings(deps)
  const threshold = Money.parse(settings.rfq_threshold || '0', LOCAL_CURRENCY)
  const applies = threshold.isZero() || Money.parse(r.estimated_total, LOCAL_CURRENCY).compare(threshold) >= 0
  const count = ids(r.supplier_ids).length
  if (applies && count < settings.rfq_min_suppliers)
    throw new ValidationError(
      __('Bu teklif isteği en az {rfq_min_suppliers} tedarikçiye gönderilmeli (şu an {count}).', { rfq_min_suppliers: settings.rfq_min_suppliers, count }),
      [{ path: 'supplierIds', message: __('en az {rfq_min_suppliers} tedarikçi', { rfq_min_suppliers: settings.rfq_min_suppliers }) }]
    )
  const now = ctx.now().toISOString()
  await deps.t.rfqs.updateVersioned({ id: r.id }, version, { status: 'sent', sent_at: now, updated_at: now })
  await ctx.activity.note(RFQ_RESOURCE, r.id, sourceText('Teklif isteği {count} tedarikçiye gönderildi.', { count }))
  ctx.audit.resource(RFQ_RESOURCE, r.id, { status: { before: 'draft', after: 'sent' } })
}

function readBid(input: unknown): BidInput {
  const r = new InputReader(input)
  const out: Record<string, unknown> = {
    rfqId: r.text('rfqId', { required: true, pattern: ID }) ?? '',
    supplierId: r.text('supplierId', { required: true, pattern: ID }) ?? '',
  }
  for (const k of ['receivedAt', 'validUntil'] as const) {
    const v = r.text(k, { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
    if (v) out[k] = v
  }
  const currency = r.text('currencyCode', { pattern: /^[A-Z]{3}$/ })
  if (currency) out.currencyCode = currency
  const term = r.text('paymentTermId', { pattern: ID })
  if (term) out.paymentTermId = term
  const lead = r.int('leadDays', { min: 0, max: 3650 })
  if (lead !== undefined) out.leadDays = lead
  const notes = r.text('notes', { max: 1000 })
  if (notes) out.notes = notes
  const raw = (input as { lines?: unknown } | null)?.lines
  const lines: Array<Record<string, unknown>> = []
  if (!Array.isArray(raw)) r.issues.push({ path: 'lines', message: __('dizi olmalı') })
  else
    for (const [i, item] of raw.entries()) {
      const l = new InputReader(item)
      const line: Record<string, unknown> = {
        rfqLineId: l.text('rfqLineId', { required: true, pattern: ID }) ?? '',
        unitPrice:
          l.text('unitPrice', { required: true, pattern: PRICE, patternMessage: __('en çok 4 ondalıklı sayı') }) ?? '',
      }
      const discount = l.text('discount', { max: 6 })
      if (discount) line.discount = discount
      const offered = l.text('qtyOffered', { pattern: QTY, patternMessage: __('en çok 3 ondalıklı pozitif sayı') })
      if (offered) line.qtyOffered = offered
      const ld = l.int('leadDays', { min: 0, max: 3650 })
      if (ld !== undefined) line.leadDays = ld
      r.absorb(`lines.${i}`, l)
      lines.push(line)
    }
  out.lines = lines
  r.done()
  return out as unknown as BidInput
}

/** Seçilen teklif satırın en düşük fiyatıyla aynı mı (eşit fiyatta seçim serbesttir) */
function sameOffer(line: RfqComparisonDto['lines'][number], bidId: string): boolean {
  const price = (id: string | null) => line.offers.find((o) => o.bidId === id)?.unitPriceLocal
  return line.lowestBidId === bidId || (!!price(bidId) && price(bidId) === price(line.lowestBidId))
}

/** Kazanan fiyat (iskonto düşülmüş) tedarikçi fiyat listesine yazılır: aynı ürün ve para biriminin kademesiz kaydı güncellenir. */
async function saveWinningPrice(deps: PurchaseDeps, ctx: Ctx, bid: BidRow, line: RfqLineRow, ordered: OrderLineRow) {
  const unit = (await deps.products.purchasable(line.variant_id)).purchaseUomCode
  // Tedarikçi fiyatı satın alma birimindedir; başka birimde alınan teklif listeye yazılmaz.
  if (line.uom_code !== unit) return
  const now = ctx.now().toISOString()
  const values = {
    unit_price: netUnitPrice(ordered.line_subtotal, ordered.qty_ordered),
    lead_days: bid.lead_days,
    valid_from: today(ctx),
    valid_to: bid.valid_until >= today(ctx) ? bid.valid_until : '',
    updated_at: now,
  }
  const known = (await deps.t.supplierPrices.find({ supplier_id: bid.supplier_id, variant_id: line.variant_id, currency_code: bid.currency_code })).find((p) => qty(p.min_qty).isZero())
  if (known) await deps.t.supplierPrices.update({ id: known.id }, { ...values, version: known.version + 1 })
  else
    await deps.t.supplierPrices.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      supplier_id: bid.supplier_id,
      variant_id: line.variant_id,
      supplier_product_code: '',
      supplier_product_name: '',
      min_qty: '0',
      currency_code: bid.currency_code,
      is_preferred: 0,
      version: 1,
      created_at: now,
      ...values,
    })
}

// --- İşleyiciler -------------------------------------------------------------------------------

export function rfqQueryHandlers(deps: PurchaseDeps) {
  const list: QueryHandlerRegistration<{ status?: string }, RfqDto[]> = {
    query: ListRfqs,
    access: RFQ_READ,
    async handle(input) {
      const rows = await deps.t.rfqs.find(input?.status ? { status: input.status as RfqRow['status'] } : {}, {
        orderBy: [['created_at', 'desc']],
      })
      const suppliers = await supplierNames(deps)
      const bids = await deps.t.bids.find({})
      const out: RfqDto[] = []
      for (const r of rows) {
        const orders = r.status === 'awarded' ? await deps.t.orders.find({ rfq_id: r.id }, { orderBy: [['created_at', 'asc']] }) : []
        out.push(toRfq(r, suppliers, bids.filter((b) => b.rfq_id === r.id).length, orders.map((o) => o.number).join(', ')))
      }
      return out
    },
  }
  const page: QueryHandlerRegistration<{ status?: RfqRow['status'] } & { grid: PageRequest }, PageResult<RfqDto>> = {
    query: PageRfqs,
    access: RFQ_READ,
    async handle(input, ctx) {
      const found = await tablePage<RfqRow>(
        deps.t.rfqs,
        {
          views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RFQ_RESOURCE) } }], open: [{ status: { in: ['draft', 'sent', 'bids_received'] } }] }, where: input.status ? { status: input.status } : {}, orderBy: [['created_at', 'desc']] },
        readPageRequest(new InputReader(input)),
        { number: 'number', orderNo: orderSearch(deps) }
      )
      const [suppliers, bids, orders] = await Promise.all([
        supplierNames(deps, found.rows.flatMap((r) => ids(r.supplier_ids))),
        deps.t.bids.select({ where: { rfq_id: { in: found.rows.map((r) => r.id) } } }),
        deps.t.orders.select({ where: { rfq_id: { in: found.rows.map((r) => r.id) } }, orderBy: [['created_at', 'asc']] }),
      ])
      const numbers = Map.groupBy(orders, (o) => o.rfq_id)
      return {
        ...found,
        rows: found.rows.map((r) => toRfq(r, suppliers, bids.filter((b) => b.rfq_id === r.id).length, (numbers.get(r.id) ?? []).map((o) => o.number).join(', '))),
      }
    },
  }
  const idOnly = (input: unknown) => {
    const r = new InputReader(input)
    const id = r.text('id', { required: true, pattern: ID }) ?? ''
    r.done()
    return { id }
  }
  const get: QueryHandlerRegistration<{ id: string }, RfqDetailDto> = {
    query: GetRfq,
    access: RFQ_READ,
    validate: idOnly,
    handle: (input) => rfqDetail(deps, input.id),
  }
  const comparison: QueryHandlerRegistration<{ id: string }, RfqComparisonDto> = {
    query: GetRfqComparison,
    access: RFQ_READ,
    validate: idOnly,
    handle: (input, ctx) => compare(deps, ctx as Ctx, input.id),
  }
  return [list, page, get, comparison]
}

export function rfqCommandHandlers(deps: PurchaseDeps) {
  const create: CommandHandlerRegistration<RfqInput, RfqDetailDto> = {
    command: CreateRfq,
    access: RFQ_CREATE,
    validate: (input) => readRfq(input, false),
    async handle(input, ctx) {
      const built = await buildRfq(deps, input)
      const now = ctx.now().toISOString()
      const row: RfqRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(RFQ_SEQUENCE.code),
        status: 'draft',
        supplier_ids: JSON.stringify(input.supplierIds),
        deadline: input.deadline ?? '',
        currency_code: built.currency,
        terms_text: input.termsText ?? '',
        estimated_total: built.total,
        buyer_user_id: ctx.principal?.userId ?? null,
        winner_bid_id: null,
        award_reason: '',
        order_id: null,
        sent_at: '',
        awarded_at: '',
        mailed_supplier_ids: '[]',
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.rfqs.insert(row)
      await writeLines(deps, ctx, row.id, built.lines)
      await linkRequisitions(deps, row.id)
      ctx.audit.resource(RFQ_RESOURCE, row.id)
      return rfqDetail(deps, row.id)
    },
  }

  const update: CommandHandlerRegistration<RfqInput & { id: string; version: number }, RfqDetailDto> = {
    command: UpdateRfq,
    access: RFQ_CREATE,
    validate: (input) => readRfq(input, true) as RfqInput & { id: string; version: number },
    async handle(input, ctx) {
      const r = await loadRfq(deps, input.id, true)
      if (r.status !== 'draft') throw new DomainError(__('Yalnızca taslak teklif isteği düzenlenebilir.'))
      const built = await buildRfq(deps, input)
      await deps.t.rfqs.updateVersioned({ id: r.id }, input.version, {
        supplier_ids: JSON.stringify(input.supplierIds),
        deadline: input.deadline ?? '',
        currency_code: built.currency,
        terms_text: input.termsText ?? '',
        estimated_total: built.total,
        updated_at: ctx.now().toISOString(),
      })
      await releaseRequisitions(deps, r.id)
      await writeLines(deps, ctx, r.id, built.lines)
      await linkRequisitions(deps, r.id)
      ctx.audit.resource(RFQ_RESOURCE, r.id)
      return rfqDetail(deps, r.id)
    },
  }

  const send: CommandHandlerRegistration<{ id: string; version: number }, RfqDetailDto> = {
    command: SendRfq,
    access: RFQ_CREATE,
    validate: ref,
    async handle(input, ctx) {
      await markRfqSent(deps, ctx, input.id, input.version)
      return rfqDetail(deps, input.id)
    },
  }

  const saveBid: CommandHandlerRegistration<BidInput, RfqDetailDto> = {
    command: SaveBid,
    access: RFQ_CREATE,
    validate: readBid,
    async handle(input, ctx) {
      const r = await loadRfq(deps, input.rfqId, true)
      if (r.status !== 'sent' && r.status !== 'bids_received')
        throw new DomainError(__('Teklif yalnızca gönderilmiş teklif isteğine girilir.'))
      if (!ids(r.supplier_ids).includes(input.supplierId))
        throw new ValidationError(__('Geçersiz girdi'), [
          { path: 'supplierId', message: __('bu tedarikçiden teklif istenmedi') },
        ])
      const lines = new Map((await rfqLines(deps, r.id)).map((l) => [l.id, l]))
      const issues: InputIssue[] = []
      const currency = input.currencyCode ?? r.currency_code
      if (!(await deps.refs.currencies()).includes(currency))
        issues.push({ path: 'currencyCode', message: __('para birimi tanımlı değil') })
      if (input.paymentTermId && !(await deps.refs.paymentTerms()).some((t) => t.id === input.paymentTermId))
        issues.push({ path: 'paymentTermId', message: __('ödeme koşulu bulunamadı') })
      for (const [i, l] of input.lines.entries()) {
        if (!lines.has(l.rfqLineId))
          issues.push({ path: `lines.${i}.rfqLineId`, message: __('teklif isteğinde olmayan satır') })
        if (!parsePercent(l.discount ?? ''))
          issues.push({ path: `lines.${i}.discount`, message: __('0 ile 100 arasında, en çok 2 ondalık') })
      }
      if (!input.lines.length) issues.push({ path: 'lines', message: __('en az bir satıra fiyat girin') })
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
      const now = ctx.now().toISOString()
      const existing = await deps.t.bids.findOne({ rfq_id: r.id, supplier_id: input.supplierId })
      const header = {
        received_at: input.receivedAt ?? today(ctx),
        valid_until: input.validUntil ?? '',
        currency_code: currency,
        payment_term_id: input.paymentTermId ?? null,
        lead_days: input.leadDays ?? null,
        notes: input.notes ?? '',
        updated_at: now,
      }
      let bidId: string
      if (existing) {
        bidId = existing.id
        await deps.t.bids.update({ id: bidId }, { ...header, version: existing.version + 1 })
        await deps.t.bidLines.delete({ bid_id: bidId })
      } else {
        bidId = ctx.newId()
        const row: BidRow = {
          id: bidId,
          company_id: ctx.companyId!,
          rfq_id: r.id,
          supplier_id: input.supplierId,
          ...header,
          is_winner: 0,
          version: 1,
          created_at: now,
        }
        await deps.t.bids.insert(row)
      }
      for (const l of input.lines)
        await deps.t.bidLines.insert({
          id: ctx.newId(),
          company_id: ctx.companyId!,
          bid_id: bidId,
          rfq_line_id: l.rfqLineId,
          unit_price: dot(l.unitPrice),
          discount: percentText(parsePercent(l.discount ?? '')!),
          qty_offered: normalizeQty(dot(l.qtyOffered ?? lines.get(l.rfqLineId)!.qty)),
          lead_days: l.leadDays ?? null,
          is_awarded: 0,
        })
      await deps.t.rfqs.update({ id: r.id }, { status: 'bids_received', updated_at: now })
      const supplier = (await supplierNames(deps)).get(input.supplierId)?.name ?? ''
      await ctx.activity.note(RFQ_RESOURCE, r.id, `${supplier} teklifi ${existing ? sourceText('güncellendi') : sourceText('girildi')}.`)
      return rfqDetail(deps, r.id)
    },
  }

  const award: CommandHandlerRegistration<AwardRfqInput, RfqDetailDto> = {
    command: AwardRfq,
    access: RFQ_AWARD,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const bidId = r.text('bidId', { pattern: ID })
      const reason = r.text('reason', { max: 500 })
      const savePrices = r.bool('savePrices') ?? false
      const raw = (input as { lines?: unknown } | null)?.lines
      const lines: Array<{ rfqLineId: string; bidId: string }> = []
      if (raw !== undefined && !Array.isArray(raw)) r.issues.push({ path: 'lines', message: __('dizi olmalı') })
      for (const [i, item] of (Array.isArray(raw) ? raw : []).entries()) {
        const l = new InputReader(item)
        lines.push({ rfqLineId: l.text('rfqLineId', { required: true, pattern: ID }) ?? '', bidId: l.text('bidId', { required: true, pattern: ID }) ?? '' })
        r.absorb(`lines.${i}`, l)
      }
      if (!bidId && !lines.length) r.issues.push({ path: 'bidId', message: __('kazanan teklifi seçin') })
      r.done()
      return { id, version, ...(bidId ? { bidId } : { lines }), ...(reason ? { reason } : {}), ...(savePrices ? { savePrices } : {}) }
    },
    async handle(input, ctx) {
      const r = await loadRfq(deps, input.id, true)
      if (r.status !== 'bids_received')
        throw new DomainError(__('Kazanan yalnızca teklifleri alınmış teklif isteğinde seçilir.'))
      const bids = new Map((await deps.t.bids.find({ rfq_id: r.id })).map((b) => [b.id, b]))
      const lines = await rfqLines(deps, r.id)
      const offers = new Map<string, BidLineRow[]>()
      for (const b of bids.values()) offers.set(b.id, await deps.t.bidLines.find({ bid_id: b.id }))
      const offerOf = (bidId: string, lineId: string) => offers.get(bidId)?.find((o) => o.rfq_line_id === lineId)
      const fail = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])
      if (input.bidId && !bids.has(input.bidId)) throw fail('bidId', __('teklif bulunamadı'))
      const chosen = new Map(input.bidId ? lines.filter((l) => offerOf(input.bidId!, l.id)).map((l) => [l.id, input.bidId!]) : input.lines!.map((l) => [l.rfqLineId, l.bidId]))
      for (const [lineId, bidId] of chosen)
        if (!offerOf(bidId, lineId)) throw fail('lines', __('seçilen tedarikçi bu satıra teklif vermedi'))
      const comparison = await compare(deps, ctx, r.id)
      const winners = [...new Set(chosen.values())]
      // İş kuralı 3: en düşük teklif seçilmediyse gerekçe istenir. Bölünen istekte her satır kendi en düşüğüyle karşılaştırılır.
      const dearer =
        winners.length === 1 && chosen.size === lines.filter((l) => offerOf(winners[0]!, l.id)).length
          ? !!comparison.lowestBidId && comparison.lowestBidId !== winners[0]
          : comparison.lines.some((l) => chosen.has(l.rfqLineId) && !!l.lowestBidId && !sameOffer(l, chosen.get(l.rfqLineId)!))
      if (dearer && (await loadSettings(deps)).require_award_reason && !input.reason)
        throw new ValidationError(__('En düşük teklif seçilmedi; seçim gerekçesini yazın.'), [
          { path: 'reason', message: __('en düşük teklif seçilmediğinde gerekçe zorunlu') },
        ])
      if (input.savePrices && !(await ctx.can(SP_MANAGE.permission))) throw new AuthorizationError(__('Tedarikçi fiyatlarını güncelleme yetkiniz yok.'))
      await deps.t.rfqs.updateVersioned({ id: r.id }, input.version, { updated_at: ctx.now().toISOString() })
      const orderDate = today(ctx)
      const now = ctx.now().toISOString()
      const names = await supplierNames(deps)
      const touched = new Map<string, string[]>()
      const opened: Array<{ id: string; number: string; supplier: string }> = []
      for (const bidId of winners) {
        const bid = bids.get(bidId)!
        const won = lines.filter((l) => chosen.get(l.id) === bidId).map((l) => ({ l, o: offerOf(bidId, l.id)! }))
        // Satıra özel süre verildiyse sipariş en geç gelen satıra göre beklenir.
        const lead = won.map(({ o }) => o.lead_days ?? bid.lead_days).filter((d): d is number => d !== null)
        const expected = lead.length ? new Date(Date.parse(`${orderDate}T00:00:00Z`) + Math.max(...lead) * 86_400_000).toISOString().slice(0, 10) : undefined
        const open = new Set<string>()
        for (const { l } of won)
          for (const rl of ids(l.requisition_line_ids)) {
            const line = await deps.t.requisitionLines.findOne({ id: rl })
            if (line && !line.order_line_id) {
              open.add(rl)
              touched.set(line.requisition_id, [])
            }
          }
        const orderId = await createOrder(
          deps,
          ctx,
          {
            supplierId: bid.supplier_id,
            orderDate,
            currencyCode: bid.currency_code,
            ...(bid.payment_term_id ? { paymentTermId: bid.payment_term_id } : {}),
            ...(expected ? { expectedDate: expected } : {}),
            ...(r.buyer_user_id ? { buyerUserId: r.buyer_user_id } : {}),
            notesInternal: sourceText('Teklif isteği {number}', { number: r.number }),
            lines: won.map(({ l, o }) => {
              const req = ids(l.requisition_line_ids)
              return {
                variantId: l.variant_id,
                qty: o.qty_offered,
                uomCode: l.uom_code,
                description: l.description,
                unitPrice: o.unit_price,
                discount: o.discount,
                ...(req.length === 1 ? { requisitionLineId: req[0]! } : {}),
              }
            }),
          },
          { rfqId: r.id }
        )
        // Talep satırları açılan sipariş satırına bağlanır.
        const created = await deps.t.orderLines.find({ order_id: orderId }, { orderBy: [['sequence', 'asc']] })
        for (const [i, { l, o }] of won.entries()) {
          for (const rl of ids(l.requisition_line_ids)) if (open.has(rl)) await deps.t.requisitionLines.update({ id: rl }, { order_id: orderId, order_line_id: created[i]!.id })
          await deps.t.bidLines.update({ id: o.id }, { is_awarded: 1 })
          if (input.savePrices) await saveWinningPrice(deps, ctx, bid, l, created[i]!)
        }
        await deps.t.bids.update({ id: bid.id }, { is_winner: 1, updated_at: now })
        opened.push({ id: orderId, number: (await deps.t.orders.findOne({ id: orderId }))!.number, supplier: names.get(bid.supplier_id)?.name ?? '' })
      }
      // Kimseye verilmeyen satırın talebi yeniden satın alınacaklara düşer.
      for (const l of lines.filter((x) => !chosen.has(x.id)))
        for (const rl of await deps.t.requisitionLines.find({ rfq_line_id: l.id })) await deps.t.requisitionLines.update({ id: rl.id }, { rfq_line_id: null })
      await deps.t.rfqs.update(
        { id: r.id },
        {
          status: 'awarded',
          // Birden çok kazanan varsa tek "kazanan teklif" yoktur; siparişler `rfq_id` ile bulunur.
          winner_bid_id: winners.length === 1 ? winners[0]! : null,
          award_reason: input.reason ?? '',
          order_id: opened[0]!.id,
          awarded_at: now,
          updated_at: now,
        }
      )
      const numbers = opened.map((o) => o.number).join(', ')
      for (const rid of touched.keys()) {
        await refreshProgress(deps, ctx, rid)
        await ctx.activity.note(REQUISITION_RESOURCE, rid, sourceText('{number} teklif isteğinden {number2} siparişi açıldı.', { number: r.number, number2: numbers }))
      }
      await ctx.activity.note(
        RFQ_RESOURCE,
        r.id,
        sourceText('Kazanan: {supplier}; {number} taslak siparişi açıldı.{reason}', {
          supplier: opened.map((o) => o.supplier).join(', '),
          number: numbers,
          reason: input.reason ? sourceText(' Gerekçe: {reason}', { reason: input.reason }) : '',
        })
      )
      ctx.audit.resource(RFQ_RESOURCE, r.id, { status: { before: r.status, after: 'awarded' } })
      return rfqDetail(deps, r.id)
    },
  }

  const cancel: CommandHandlerRegistration<{ id: string; version: number }, RfqDetailDto> = {
    command: CancelRfq,
    access: RFQ_CREATE,
    validate: ref,
    async handle(input, ctx) {
      const r = await loadRfq(deps, input.id, true)
      if (r.status === 'awarded' || r.status === 'cancelled')
        throw new DomainError(__('Sonuçlanmış teklif isteği iptal edilemez.'))
      await deps.t.rfqs.updateVersioned({ id: r.id }, input.version, {
        status: 'cancelled',
        updated_at: ctx.now().toISOString(),
      })
      await releaseRequisitions(deps, r.id)
      ctx.audit.resource(RFQ_RESOURCE, r.id, { status: { before: r.status, after: 'cancelled' } })
      return rfqDetail(deps, r.id)
    },
  }

  return [create, update, send, saveBid, award, cancel]
}
