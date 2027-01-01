/**
 * Satın alınacaklar (ADR-0072): onaylı taleplerin açık satırları tek listede toplanır; seçilenler tedarikçi ve depoya göre
 * birleştirilip taslak siparişe dönüşür. Talep ekranındaki "Siparişe aktar" da aynı yolu kullanır.
 */
import { DomainError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type InputIssue, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListRequisitionPool, OrderPoolLines, type OrderPoolInput, type PoolLineDto, type PurchaseOrderLineInput } from '../contracts/index.ts'
import { sumQty } from '../domain/purchase.ts'
import { LOCAL_CURRENCY, O_CREATE, today, type PurchaseDeps } from './deps.ts'
import { offerBook } from './offers.ts'
import { createOrder, orderLines } from './orders.ts'
import type { RequisitionLineRow, RequisitionRow } from './rows.ts'
import { resolvePrice, variantNames } from './supplier-prices.ts'

type Ctx = Omit<HandlerContext, 'publish'>

export const CONVERTIBLE: ReadonlyArray<RequisitionRow['status']> = ['approved', 'in_progress']
const RFQ_OPEN = ['draft', 'sent', 'bids_received'] as const

export interface PoolChoice {
  readonly requisition: RequisitionRow
  readonly line: RequisitionLineRow
  readonly supplierId: string
  readonly variantId: string
}

/** Seçilen talep satırlarından tedarikçi × depo başına bir taslak sipariş açar ve satırları bağlar. */
export async function createPoolOrders(deps: PurchaseDeps, ctx: Ctx, choices: readonly PoolChoice[]) {
  const date = today(ctx)
  const created: Array<{ id: string; number: string; supplierId: string }> = []
  for (const items of Map.groupBy(choices, (c) => `${c.supplierId}|${c.requisition.warehouse_id ?? ''}`).values()) {
    const { supplierId, requisition } = items[0]!
    const supplier = await deps.partners.get(supplierId)
    const currency = supplier?.currencyCode ?? LOCAL_CURRENCY
    // Aynı ürünün ihtiyaçları tek satırda toplanır: miktar kademesi toplam miktara göre bulunur.
    const merged = [...Map.groupBy(items, (c) => `${c.variantId}|${c.line.uom_code}|${c.line.variant_id ? '' : c.line.id}`).values()]
    const lines: PurchaseOrderLineInput[] = []
    for (const group of merged) {
      const { line, variantId } = group[0]!
      const requested = sumQty(group.map((c) => c.line.qty))
      // Fiyat satın alma birimindedir: talep başka birimdeyse miktar o birime çevrilir.
      const { purchaseUomCode: unit } = await deps.products.purchasable(variantId)
      const converted = line.variant_id && unit && line.uom_code && unit !== line.uom_code ? await deps.products.convert(variantId, requested, line.uom_code, unit) : undefined
      const wanted = converted ?? requested
      const resolved = await resolvePrice(deps, { supplierId, variantId, qty: wanted, date, currency })
      // Fiyat sırası (iş kuralı 1) bulunamazsa ve sipariş TL ise talepteki tahmini fiyat kullanılır.
      const estimate = group.find((c) => c.line.estimated_price)?.line.estimated_price
      const needed = group.map((c) => c.line.needed_by || c.requisition.needed_by).filter(Boolean).sort()[0]
      lines.push({
        variantId,
        qty: wanted,
        ...(line.variant_id && line.uom_code ? { uomCode: converted ? unit : line.uom_code } : {}),
        ...(line.variant_id ? {} : { description: line.description }),
        ...(!resolved.found && currency === LOCAL_CURRENCY && estimate ? { unitPrice: estimate } : {}),
        ...(needed && needed >= date ? { expectedDate: needed } : {}),
        ...(group.length === 1 ? { requisitionLineId: line.id } : {}),
      })
    }
    // Siparişin beklenen günü ilk ihtiyaç günüdür; geçmişte kaldıysa alıcı tedarikçiyle belirler.
    const first = lines.map((l) => l.expectedDate).filter((d): d is string => !!d).sort()[0]
    const numbers = [...new Set(items.map((c) => c.requisition.number))]
    const orderId = await createOrder(deps, ctx, {
      supplierId,
      orderDate: date,
      ...(first ? { expectedDate: first } : {}),
      ...(requisition.warehouse_id ? { warehouseId: requisition.warehouse_id } : {}),
      ...(ctx.principal?.userId ? { buyerUserId: ctx.principal.userId } : {}),
      notesInternal: sourceText('Talep {number}', { number: numbers.join(', ') }),
      lines,
    }).catch((error: unknown) => {
      if (error instanceof ValidationError)
        throw new ValidationError(
          __('{name} için sipariş açılamadı: {message}', { name: supplier?.name ?? __('Tedarikçi'), message: error.issues.map((x) => x.message).join('; ') || error.message }),
          error.issues
        )
      throw error
    })
    const written = await orderLines(deps, orderId)
    for (const [i, group] of merged.entries())
      for (const { line } of group) await deps.t.requisitionLines.update({ id: line.id }, { order_id: orderId, order_line_id: written[i]!.id })
    created.push({ id: orderId, number: (await deps.t.orders.findOne({ id: orderId }))!.number, supplierId })
  }
  return created
}

/** Talep satırının bekletildiği açık teklif istekleri: talep satırı → teklif isteği */
async function openRfqs(deps: PurchaseDeps, lines: readonly RequisitionLineRow[]) {
  const ids = [...new Set(lines.flatMap((l) => l.rfq_line_id ?? []))]
  if (!ids.length) return new Map<string, { id: string; number: string }>()
  const rows = await deps.t.rfqLines.select({ where: { id: { in: ids } } })
  const open = new Map((await deps.t.rfqs.select({ where: { id: { in: rows.map((r) => r.rfq_id) }, status: { in: RFQ_OPEN } } })).map((r) => [r.id, r]))
  return new Map(rows.flatMap((r) => (open.has(r.rfq_id) ? [[r.id, { id: r.rfq_id, number: open.get(r.rfq_id)!.number }] as const] : [])))
}

export function poolQueryHandlers(deps: PurchaseDeps) {
  const list: QueryHandlerRegistration<Record<string, never>, PoolLineDto[]> = {
    query: ListRequisitionPool,
    access: O_CREATE,
    async handle(_input, ctx) {
      const requisitions = new Map((await deps.t.requisitions.select({ where: { status: { in: CONVERTIBLE } } })).map((r) => [r.id, r]))
      if (!requisitions.size) return []
      const lines = (await deps.t.requisitionLines.select({ where: { requisition_id: { in: [...requisitions.keys()] } } })).filter((l) => !l.order_line_id)
      const [variants, users, rfqs, book] = await Promise.all([
        variantNames(deps),
        deps.refs.users(),
        openRfqs(deps, lines),
        offerBook(deps, lines.flatMap((l) => l.variant_id ?? []), today(ctx)),
      ])
      const names = new Map(users.map((u) => [u.id, u.name]))
      return lines
        .map((l): PoolLineDto => {
          const r = requisitions.get(l.requisition_id)!
          const offers = l.variant_id ? book.offers(l.variant_id, l.qty) : []
          return {
            lineId: l.id,
            requisitionId: r.id,
            requisitionNo: r.number,
            requestedByName: r.requested_by ? (names.get(r.requested_by) ?? '') : '',
            department: r.department,
            reason: r.reason,
            variantId: l.variant_id,
            variantCode: l.variant_id ? (variants.get(l.variant_id)?.code ?? '') : '',
            description: l.description,
            qty: l.qty,
            uomCode: l.uom_code,
            neededBy: l.needed_by || r.needed_by,
            warehouseId: r.warehouse_id,
            estimatedPrice: l.estimated_price,
            rfq: (l.rfq_line_id && rfqs.get(l.rfq_line_id)) || null,
            supplierId: l.suggested_supplier_id ?? offers.find((o) => o.isPreferred)?.supplierId ?? offers[0]?.supplierId ?? null,
            offers,
          }
        })
        .sort((a, b) => (a.neededBy || '9').localeCompare(b.neededBy || '9') || a.requisitionNo.localeCompare(b.requisitionNo))
    },
  }
  return [list]
}

export function poolCommandHandlers(
  deps: PurchaseDeps,
  after: (ctx: Ctx, requisitionIds: readonly string[], orders: ReadonlyArray<{ number: string }>) => Promise<void>
) {
  const order: CommandHandlerRegistration<OrderPoolInput, { readonly orders: ReadonlyArray<{ readonly id: string; readonly number: string; readonly supplierId: string }> }> = {
    command: OrderPoolLines,
    access: O_CREATE,
    validate(input) {
      const r = new InputReader(input)
      const raw = (input as { lines?: unknown } | null)?.lines
      const lines: Array<OrderPoolInput['lines'][number]> = []
      if (!Array.isArray(raw) || !raw.length) r.issues.push({ path: 'lines', message: __('en az bir satır seçin') })
      else if (raw.length > 200) r.issues.push({ path: 'lines', message: __('en çok {max} satır seçilebilir', { max: 200 }) })
      else
        for (const [i, item] of raw.entries()) {
          const l = new InputReader(item)
          const lineId = l.text('lineId', { required: true, pattern: ID }) ?? ''
          const supplierId = l.text('supplierId', { pattern: ID }) ?? ''
          const variantId = l.text('variantId', { pattern: ID })
          if (!supplierId) l.issues.push({ path: 'supplierId', message: __('tedarikçi seçin') })
          r.absorb(`lines.${i}`, l)
          lines.push({ lineId, supplierId, ...(variantId ? { variantId } : {}) })
        }
      r.done()
      return { lines }
    },
    async handle(input, ctx) {
      const rows = new Map((await deps.t.requisitionLines.select({ where: { id: { in: input.lines.map((l) => l.lineId) } } })).map((l) => [l.id, l]))
      const requisitions = new Map<string, RequisitionRow>()
      // Talepler kilitlenir: aynı satır iki alıcının siparişine girmesin.
      for (const id of [...new Set([...rows.values()].map((l) => l.requisition_id))].sort()) {
        const r = await deps.t.requisitions.lockForUpdate({ id })
        if (r && CONVERTIBLE.includes(r.status)) requisitions.set(id, r)
      }
      const fresh = new Map((await deps.t.requisitionLines.select({ where: { id: { in: [...rows.keys()] } } })).map((l) => [l.id, l]))
      const issues: InputIssue[] = []
      const choices: PoolChoice[] = []
      for (const [i, c] of [...new Map(input.lines.map((l) => [l.lineId, l])).values()].entries()) {
        const line = fresh.get(c.lineId)
        const requisition = line && requisitions.get(line.requisition_id)
        if (!line || !requisition || line.order_line_id) throw new DomainError(__('Seçilen satırlardan biri artık açık değil; listeyi yenileyip yeniden seçin.'))
        const variantId = line.variant_id ?? c.variantId
        if (variantId) choices.push({ requisition, line, supplierId: c.supplierId, variantId })
        else issues.push({ path: `lines.${i}.variantId`, message: __('{description}: katalog dışı satır için ürün seçin', { description: line.description }) })
      }
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
      const orders = await createPoolOrders(deps, ctx, choices)
      await after(ctx, [...requisitions.keys()], orders)
      return { orders }
    },
  }
  return [order]
}
