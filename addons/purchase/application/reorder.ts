/**
 * İkmal önerisi (Modül Kitapçığı 15.6 iş kuralı 10, kabul kriteri 5): stock.reorder-suggested.v1
 * ayara göre taslak talep veya doğrudan taslak sipariş olarak açılır. Aynı varyant ve depo için açık
 * öneri varsa ve bağlı belge hâlâ taslaksa yeni belge açılmaz, miktar güncellenir.
 */
import { NotFoundError, __, sourceText } from '@atlas/kernel'
import {
  defineCommand,
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import { DismissReorderSuggestion, ListReorderSuggestions, type ReorderSuggestionDto } from '../contracts/index.ts'
import { normalizeQty, qty as parseQty, qtyText } from '../domain/purchase.ts'
import { LOCAL_CURRENCY, O_RECORD, today, type PurchaseDeps } from './deps.ts'
import { createOrder, setDraftLineQty } from './orders.ts'
import { createRequisition, REQUISITION_RESOURCE } from './requisitions.ts'
import type { ReorderSuggestionRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { variantNames } from './supplier-prices.ts'

type Ctx = Omit<HandlerContext, 'publish'>

export interface InboundReorder {
  readonly variantId: string
  readonly warehouseId: string
  readonly qty: string
  /** buy (satın alma) veya boş; manufacture vb. satın almaya gelmez */
  readonly route: string
  readonly originRef: string
  /** true: miktar açık taslağa eklenir (kabul edilen planlama önerisi) */
  readonly additional: boolean
  readonly neededBy: string
}

/** İç komut: stock.reorder-suggested.v1 olayını işler (yalnızca olay tüketicisi çağırır). */
export const RecordReorderSuggestion = defineCommand<InboundReorder, void>('purchase.record-reorder-suggestion.v1')

const RQ_READ = { permission: 'purchase.requisition.read' } as const
const RQ_UPDATE = { permission: 'purchase.requisition.update' } as const

/** Bağlı belge hâlâ taslak mı (miktarı güncellenebilir mi)? */
async function targetIsDraft(deps: PurchaseDeps, s: ReorderSuggestionRow): Promise<boolean> {
  if (s.target_type === 'order') return (await deps.t.orders.findOne({ id: s.target_id }))?.status === 'draft'
  return (await deps.t.requisitions.findOne({ id: s.target_id }))?.status === 'draft'
}

/** Tercihli (yoksa geçerli ilk) tedarikçi fiyatının tedarikçisi; yoksa doğrudan sipariş açılamaz. */
async function preferredSupplier(deps: PurchaseDeps, variantId: string, date: string): Promise<string | undefined> {
  const prices = (await deps.t.supplierPrices.find({ variant_id: variantId })).filter(
    (p) => (!p.valid_from || p.valid_from <= date) && (!p.valid_to || date <= p.valid_to)
  )
  const pick = prices.find((p) => p.is_preferred === 1) ?? prices[0]
  if (!pick) return undefined
  const supplier = await deps.partners.get(pick.supplier_id)
  return supplier && supplier.riskStatus !== 'blocked' ? pick.supplier_id : undefined
}

const earlier = (a: string, b: string) => (a && b ? (a < b ? a : b) : a || b)

async function updateRequisitionQty(deps: PurchaseDeps, ctx: Ctx, s: ReorderSuggestionRow, qty: string, neededBy: string) {
  const [head, line] = [await deps.t.requisitions.findOne({ id: s.target_id }), await deps.t.requisitionLines.findOne({ id: s.target_line_id })]
  await deps.t.requisitionLines.update({ id: s.target_line_id }, { qty, needed_by: earlier(line?.needed_by ?? '', neededBy) })
  await deps.t.requisitions.update({ id: s.target_id }, { needed_by: earlier(head?.needed_by ?? '', neededBy), updated_at: ctx.now().toISOString() })
}

/** Açık taslağın yeni miktarı: planlama önerisi eklenir; toplam eksik bildirimi planlanan miktarı azaltmaz. */
function nextQty(open: ReorderSuggestionRow, e: InboundReorder, qty: string): string {
  const [had, now] = [parseQty(open.qty), parseQty(qty)]
  if (e.additional) return qtyText(had.add(now))
  return open.planned === 1 && had.compare(now) > 0 ? open.qty : qty
}

async function openTarget(
  deps: PurchaseDeps,
  ctx: Ctx,
  e: InboundReorder,
  qty: string
): Promise<Pick<ReorderSuggestionRow, 'target_type' | 'target_id' | 'target_line_id'>> {
  const settings = await loadSettings(deps)
  const date = today(ctx)
  const supplierId = await preferredSupplier(deps, e.variantId, date)
  if (settings.reorder_target === 'order' && supplierId) {
    const supplier = await deps.partners.get(supplierId)
    const orderId = await createOrder(deps, ctx, {
      supplierId,
      orderDate: date,
      currencyCode: supplier?.currencyCode ?? LOCAL_CURRENCY,
      ...(e.warehouseId && deps.modules.has('stock') ? { warehouseId: e.warehouseId } : {}),
      ...(e.neededBy >= date ? { expectedDate: e.neededBy } : {}),
      notesInternal: sourceText('İkmal önerisi{originRef}', { originRef: e.originRef ? ` (${e.originRef})` : '' }),
      lines: [{ variantId: e.variantId, qty }],
    })
    return { target_type: 'order', target_id: orderId, target_line_id: '' }
  }
  // Ayar talep ise veya tercihli tedarikçi yoksa taslak talep açılır.
  const id = await createRequisition(deps, ctx, {
    source: 'reorder',
    ...(e.originRef ? { originRef: e.originRef } : {}),
    ...(e.warehouseId ? { warehouseId: e.warehouseId } : {}),
    ...(e.neededBy ? { neededBy: e.neededBy } : {}),
    reason: e.additional ? sourceText('İhtiyaç planlaması (MRP)') : sourceText('Kritik stok ikmal önerisi'),
    lines: [{ variantId: e.variantId, qty, ...(supplierId ? { suggestedSupplierId: supplierId } : {}) }],
  })
  const line = (await deps.t.requisitionLines.find({ requisition_id: id }))[0]!
  await ctx.activity.note(REQUISITION_RESOURCE, id, sourceText('Stok ikmal önerisinden açıldı.'))
  return { target_type: 'requisition', target_id: id, target_line_id: line.id }
}

async function targetNumbers(deps: PurchaseDeps) {
  const out = new Map<string, { no: string; status: string }>()
  for (const o of await deps.t.orders.find({})) out.set(o.id, { no: o.number, status: o.status })
  for (const r of await deps.t.requisitions.find({})) out.set(r.id, { no: r.number, status: r.status })
  return out
}

export function reorderQueryHandlers(deps: PurchaseDeps) {
  const list: QueryHandlerRegistration<{ status?: 'open' | 'done' | 'dismissed' }, ReorderSuggestionDto[]> = {
    query: ListReorderSuggestions,
    access: RQ_READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const raw = r.text('status', { max: 20 })
      r.done()
      const status = raw === 'open' || raw === 'done' || raw === 'dismissed' ? raw : undefined
      return status ? { status } : {}
    },
    async handle(input) {
      const [rows, variants, targets] = await Promise.all([
        deps.t.reorderSuggestions.find({}),
        variantNames(deps),
        targetNumbers(deps),
      ])
      return rows
        .map((s): ReorderSuggestionDto => {
          const target = targets.get(s.target_id)
          // Bağlı belge taslaktan çıktıysa (onaya gitti, onaylandı) öneri tamamlanmış sayılır.
          const status = s.status === 'open' && target && target.status !== 'draft' ? 'done' : s.status
          return {
            id: s.id,
            variantId: s.variant_id,
            variantCode: variants.get(s.variant_id)?.code ?? '',
            variantName: variants.get(s.variant_id)?.name ?? '',
            warehouseId: s.warehouse_id,
            qty: qtyText(parseQty(s.qty)),
            originRef: s.origin_ref,
            status,
            targetType: s.target_type,
            targetId: s.target_id,
            targetNo: target?.no ?? '',
            timesSuggested: s.times_suggested,
            updatedAt: s.updated_at,
          }
        })
        .filter((s) => !input.status || s.status === input.status)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    },
  }
  return [list]
}

export function reorderCommandHandlers(deps: PurchaseDeps) {
  const record: CommandHandlerRegistration<InboundReorder, void> = {
    command: RecordReorderSuggestion,
    access: O_RECORD,
    async handle(e, ctx) {
      if (e.route && e.route !== 'buy') return
      const qty = normalizeQty(e.qty)
      const now = ctx.now().toISOString()
      const open = (
        await deps.t.reorderSuggestions.find({ variant_id: e.variantId, warehouse_id: e.warehouseId, status: 'open' })
      )[0]
      if (open) {
        if (await targetIsDraft(deps, open)) {
          // Kabul kriteri 5: yeni belge açılmaz, bağlı taslaktaki miktar güncellenir.
          const total = nextQty(open, e, qty)
          if (open.target_type === 'order') await setDraftLineQty(deps, ctx, open.target_id, e.variantId, total)
          else await updateRequisitionQty(deps, ctx, open, total, e.neededBy)
          await deps.t.reorderSuggestions.update(
            { id: open.id },
            {
              qty: total,
              planned: e.additional ? 1 : open.planned,
              origin_ref: e.originRef || open.origin_ref,
              times_suggested: open.times_suggested + 1,
              updated_at: now,
            }
          )
          return
        }
        await deps.t.reorderSuggestions.update({ id: open.id }, { status: 'done', updated_at: now })
      }
      const target = await openTarget(deps, ctx, e, qty)
      await deps.t.reorderSuggestions.insert({
        id: ctx.newId(),
        company_id: ctx.companyId!,
        variant_id: e.variantId,
        warehouse_id: e.warehouseId,
        qty,
        route: e.route || 'buy',
        origin_ref: e.originRef,
        status: 'open',
        ...target,
        times_suggested: 1,
        planned: e.additional ? 1 : 0,
        version: 1,
        created_at: now,
        updated_at: now,
      })
    },
  }

  const dismiss: CommandHandlerRegistration<{ id: string }, void> = {
    command: DismissReorderSuggestion,
    access: RQ_UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const s = await deps.t.reorderSuggestions.findOne({ id: input.id })
      if (!s) throw new NotFoundError(__('İkmal önerisi bulunamadı.'))
      if (s.status !== 'open') return
      await deps.t.reorderSuggestions.update({ id: s.id }, { status: 'dismissed', updated_at: ctx.now().toISOString() })
    },
  }
  return [record, dismiss]
}
