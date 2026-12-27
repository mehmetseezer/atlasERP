/**
 * Kâr marjı (Modül Kitapçığı sales, "Ayarlar": yalnızca `product.cost.read` olanlara). Taslakta güncel maliyetle
 * hesaplanır; sipariş onaylanınca satır maliyeti `cost_snapshot` olarak saklanır, sonraki maliyet değişmez.
 */
import { AuthorizationError, Money, NotFoundError, convertMoney, __ } from '@atlas/kernel'
import { ID, InputReader, defineCommand, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetDocumentMargin, type DocumentMarginDto, type MarginDto } from '../contracts/index.ts'
import { marginOf } from '../domain/commercial.ts'
import { COST_READ, LOCAL_CURRENCY, O_FULFIL, O_READ, ORDER_RESOURCE, type SalesDeps } from './deps.ts'
import { assertVisible } from './documents.ts'
import type { HeaderRow, LineRow } from './rows.ts'
import { loadSettings } from './setup.ts'

export const marginDto = (revenue: Money, cost: Money): MarginDto => {
  const { amount, percent } = marginOf(revenue, cost)
  return { cost: cost.toDecimalString(), margin: amount.toDecimalString(), percent }
}

/** Marj gösterilir mi: ayar açık ve kullanıcı ürün maliyetini görebiliyor. */
export const showsMargin = async (deps: SalesDeps, ctx: Pick<HandlerContext, 'can'>): Promise<boolean> =>
  (await loadSettings(deps)).show_margin === 1 && (await ctx.can(COST_READ))

/** Satırın matrahı, yerel para biriminde */
export const localSubtotal = (h: Pick<HeaderRow, 'currency_code' | 'rate'>, l: Pick<LineRow, 'line_subtotal'>): Money => {
  const net = Money.parse(l.line_subtotal || '0', h.currency_code)
  return h.currency_code === LOCAL_CURRENCY ? net : convertMoney(net, h.rate, LOCAL_CURRENCY)
}

const costOf = (deps: SalesDeps, l: LineRow) =>
  deps.costs.total({ variantId: l.variant_id!, qty: l.qty, uomCode: l.uom_code ?? '' })

export function marginQueryHandlers(deps: SalesDeps) {
  const margin: QueryHandlerRegistration<{ kind: 'quotation' | 'order'; id: string }, DocumentMarginDto | null> = {
    query: GetDocumentMargin,
    access: O_READ,
    validate(input) {
      const r = new InputReader(input)
      const kind = r.text('kind', { required: true, pattern: /^(quotation|order)$/ })
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { kind: kind as 'quotation' | 'order', id }
    },
    async handle({ kind, id }, ctx) {
      if (kind === 'quotation' && !(await ctx.can('sales.quotation.read')))
        throw new AuthorizationError(__('Teklifleri görüntüleme yetkiniz yok.'))
      const isOrder = kind === 'order'
      const header = await (isOrder ? deps.t.orders.findOne({ id }) : deps.t.quotations.findOne({ id }))
      if (!header) throw new NotFoundError(isOrder ? __('Sipariş bulunamadı.') : __('Teklif bulunamadı.'))
      await assertVisible(ctx, deps.t, header, isOrder ? __('sipariş') : __('teklif'))
      if (!(await showsMargin(deps, ctx))) return null
      const rows: ReadonlyArray<LineRow & { cost_snapshot?: string | null }> = await (isOrder
        ? deps.t.orderLines.find({ document_id: id })
        : deps.t.quotationLines.find({ document_id: id }))
      const lines: Array<DocumentMarginDto['lines'][number]> = []
      let [revenue, cost, known, missingCount] = [Money.zero(LOCAL_CURRENCY), Money.zero(LOCAL_CURRENCY), 0, 0]
      let frozen = false
      for (const l of rows.filter((x) => x.type === 'product')) {
        const text = l.cost_snapshot ?? (await costOf(deps, l))
        if (l.cost_snapshot) frozen = true
        const net = localSubtotal(header, l)
        const lineCost = text === undefined ? undefined : Money.parse(text, LOCAL_CURRENCY)
        lines.push({ lineId: l.id, margin: lineCost ? marginDto(net, lineCost) : null })
        // Opsiyonel satır belge toplamına girmediği gibi marja da girmez.
        if (l.is_optional) continue
        if (!lineCost) {
          missingCount++
          continue
        }
        known++
        revenue = revenue.add(net)
        cost = cost.add(lineCost)
      }
      return { lines, total: known ? marginDto(revenue, cost) : null, missingCount, frozen }
    },
  }
  return [margin]
}

/** İç komut: onaylanan siparişin satır maliyetlerini saklar (yalnızca olay tüketicisi çağırır). */
export const RecordOrderCosts = defineCommand<{ readonly orderId: string }, void>('sales.record-order-costs.v1')

export function marginCommandHandlers(deps: SalesDeps) {
  const record: CommandHandlerRegistration<{ orderId: string }, void> = {
    command: RecordOrderCosts,
    access: O_FULFIL,
    async handle({ orderId }, ctx) {
      for (const l of await deps.t.orderLines.find({ document_id: orderId, type: 'product' })) {
        // Olay yeniden gelirse ilk maliyet korunur.
        if (l.cost_snapshot !== null) continue
        const cost = await costOf(deps, l)
        if (cost !== undefined) await deps.t.orderLines.update({ id: l.id }, { cost_snapshot: cost })
      }
      ctx.audit.resource(ORDER_RESOURCE, orderId)
    },
  }
  return [record]
}
