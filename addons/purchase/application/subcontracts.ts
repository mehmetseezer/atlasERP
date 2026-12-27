/**
 * Fason hizmet siparişi (ADR-0020): üretimin istediği hizmet için taslak sipariş açılır. Hizmet satırı onayda değil,
 * iş fasondan teslim alındıkça kabul edilir; faturalanabilir miktar buradan doğar. Olay toplam durumu taşır, tekrarı zararsızdır.
 */
import { UnitPrice, divideRounded, sourceText } from '@atlas/kernel'
import { defineCommand, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { qty as parseQty } from '../domain/purchase.ts'
import { LOCAL_CURRENCY, ORDER_RESOURCE, O_RECORD, today, type PurchaseDeps } from './deps.ts'
import { cancelDraft, createOrder, notifyBuyer, orderLines, setDraftLineQty, type OrderHooks } from './orders.ts'
import { recompute, unitCostLocal, upsertMove } from './receipts.ts'
import type { OrderRow, SubcontractRow } from './rows.ts'
import { resolvePrice } from './supplier-prices.ts'

type Ctx = Omit<HandlerContext, 'publish'>

export interface InboundSubcontract {
  readonly sourceId: string
  readonly sourceNo: string
  readonly partnerId: string
  readonly serviceVariantId: string
  readonly warehouseId: string
  readonly qty: string
  readonly qtyReceived: string
  readonly neededBy: string
  readonly cancelled: boolean
}
/** İç komut: stock.subcontract-changed.v1 olayını işler (yalnızca olay tüketicisi çağırır). */
export const RecordSubcontract = defineCommand<InboundSubcontract, void>('purchase.record-subcontract.v1')

const lineOf = async (deps: PurchaseDeps, s: SubcontractRow) => (await orderLines(deps, s.order_id)).find((l) => l.variant_id === s.variant_id)

async function openOrder(deps: PurchaseDeps, ctx: Ctx, e: InboundSubcontract): Promise<string> {
  const supplier = await deps.partners.get(e.partnerId)
  const date = today(ctx)
  const currency = supplier?.currencyCode ?? LOCAL_CURRENCY
  const price = await resolvePrice(deps, { supplierId: e.partnerId, variantId: e.serviceVariantId, qty: e.qty, date, currency })
  const id = await createOrder(deps, ctx, {
    supplierId: e.partnerId,
    orderDate: date,
    currencyCode: currency,
    warehouseId: e.warehouseId,
    ...(e.neededBy >= date ? { expectedDate: e.neededBy } : {}),
    notesInternal: sourceText('Fason üretim{sourceNo}', { sourceNo: e.sourceNo ? ` (${e.sourceNo})` : '' }),
    lines: [{ variantId: e.serviceVariantId, qty: e.qty, ...(price.found ? {} : { unitPrice: '0' }) }],
  })
  await ctx.activity.note(ORDER_RESOURCE, id, sourceText('Fason üretim için açıldı ({sourceNo}).{found}', { sourceNo: e.sourceNo, found: price.found ? '' : (' ' + sourceText('Fasoncunun bu hizmet için fiyatı yok; onaylamadan önce fiyatı girin.')) }))
  return id
}

/** Teslim alınan miktarı onaylı siparişin hizmet satırına kabul olarak yazar. */
async function recordReceipt(deps: PurchaseDeps, ctx: Ctx, s: SubcontractRow): Promise<void> {
  const line = await lineOf(deps, s)
  if (!line || parseQty(s.qty_received).isZero()) return
  await upsertMove(deps, ctx, {
    order_id: s.order_id,
    order_line_id: line.id,
    kind: 'receipt',
    source_type: 'purchase.subcontract',
    source_id: s.source_id,
    source_no: s.source_no,
    qty: s.qty_received,
  })
  // Fasondan gelen iş geri çevrilemez: tolerans aşımı uyarı olarak yazılır.
  await recompute(deps, ctx, s.order_id, { strictTolerance: false })
}

/** İş emri iptal: taslak sipariş iptal edilir, tedarikçiye gitmiş siparişe alıcı karar verir. */
async function cancelOrder(deps: PurchaseDeps, ctx: Ctx, o: OrderRow, sourceNo: string): Promise<void> {
  if (o.status === 'cancelled' || o.status === 'done') return
  if (o.status === 'draft') return cancelDraft(deps, ctx, o, sourceText('İş emri iptal edildi ({sourceNo}).', { sourceNo }))
  await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('{sourceNo} iş emri iptal edildi; fason siparişini iptal edin ya da kapatın.', { sourceNo }))
  await notifyBuyer(deps, ctx, o, sourceText('fason iş emri iptal edildi'), sourceText('{sourceNo} iptal edildi; siparişi gözden geçirin.', { sourceNo }))
}

export function subcontractCommandHandlers(deps: PurchaseDeps) {
  const record: CommandHandlerRegistration<InboundSubcontract, void> = {
    command: RecordSubcontract,
    access: O_RECORD,
    async handle(e, ctx) {
      const now = ctx.now().toISOString()
      const known = await deps.t.subcontracts.lockForUpdate({ source_id: e.sourceId })
      if (!known) {
        if (e.cancelled) return
        await deps.t.subcontracts.insert({
          id: ctx.newId(),
          company_id: ctx.companyId!,
          source_id: e.sourceId,
          source_no: e.sourceNo,
          supplier_id: e.partnerId,
          variant_id: e.serviceVariantId,
          order_id: await openOrder(deps, ctx, e),
          qty: e.qty,
          qty_received: e.qtyReceived,
          created_at: now,
          updated_at: now,
        })
        return
      }
      const next = { ...known, qty: e.qty, qty_received: e.qtyReceived }
      await deps.t.subcontracts.update({ id: known.id }, { qty: next.qty, qty_received: next.qty_received, updated_at: now })
      const o = await deps.t.orders.lockForUpdate({ id: known.order_id })
      if (!o) return
      if (e.cancelled) return cancelOrder(deps, ctx, o, e.sourceNo)
      if (o.status === 'draft' && known.qty !== e.qty) await setDraftLineQty(deps, ctx, o.id, e.serviceVariantId, e.qty)
      if ((o.status === 'confirmed' || o.status === 'done') && known.qty_received !== e.qtyReceived) await recordReceipt(deps, ctx, next)
    },
  }
  return [record]
}

/** İş, sipariş onaylanmadan teslim alınmış olabilir: kabul onayda yazılır. */
export function subcontractHooks(): OrderHooks {
  return {
    async confirmed(deps, ctx, o) {
      for (const s of await deps.t.subcontracts.find({ order_id: o.id })) await recordReceipt(deps, ctx, s)
    },
  }
}

/** Birim fiyat (ölçek 4) × kur (ölçek 6) → yerel birim maliyet (ölçek 4) */
function localUnitPrice(price: string, currency: string, rate: string): string {
  const [int = '0', frac = ''] = rate.split('.')
  const scaled = BigInt(`${int}${frac.slice(0, 6).padEnd(6, '0')}`)
  return UnitPrice.of(Number(divideRounded(BigInt(UnitPrice.parse(price, currency).value) * scaled, 1_000_000n, 'half-up')), LOCAL_CURRENCY).toDecimalString()
}

export interface ServiceRequest {
  readonly sourceIds: readonly string[]
  readonly rates: ReadonlyArray<{ readonly partnerId: string; readonly variantId: string; readonly qty: string }>
}

/** `stock.subcontract-service` katkısı: siparişteki ve fiyat listesindeki birim maliyet, yerel para biriminde. */
export async function subcontractServices(deps: PurchaseDeps, input: ServiceRequest, date: string) {
  const orders: Array<{ sourceId: string; orderNo: string; unitCost: string }> = []
  const links = input.sourceIds.length ? await deps.t.subcontracts.select({ where: { source_id: { in: input.sourceIds } } }) : []
  for (const s of links) {
    const o = await deps.t.orders.findOne({ id: s.order_id })
    if (!o || o.status === 'cancelled') continue
    const line = await lineOf(deps, s)
    const priced = !!line && Number(line.unit_price) > 0
    orders.push({ sourceId: s.source_id, orderNo: o.number, unitCost: priced ? unitCostLocal(o, line) : '' })
  }
  const rates: Array<{ partnerId: string; variantId: string; unitCost: string }> = []
  for (const r of input.rates) {
    const currency = (await deps.partners.get(r.partnerId))?.currencyCode ?? LOCAL_CURRENCY
    const price = await resolvePrice(deps, { supplierId: r.partnerId, variantId: r.variantId, qty: r.qty, date, currency })
    const rate = currency === LOCAL_CURRENCY ? '1' : await deps.refs.rate(currency, date)
    if (!price.found || !rate) continue
    rates.push({ partnerId: r.partnerId, variantId: r.variantId, unitCost: localUnitPrice(price.unitPrice, currency, rate) })
  }
  return { orders, rates }
}
