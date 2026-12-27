/** Satın alma · Talepler · İkmal önerileri (Modül Kitapçığı 15.6 iş kuralı 10). */
import { __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { DismissReorderSuggestion, ListReorderSuggestions } from '../../../contracts/index.ts'
import { dmy, str, trQty } from '../form-errors.ts'

const STATUS: Record<string, { text: string; variant: string }> = translated({
  open: { text: 'Açık', variant: 'info' },
  done: { text: 'Tamamlandı', variant: 'success' },
  dismissed: { text: 'Yok sayıldı', variant: 'neutral' },
})

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const status = str(ctx.query.status) || 'open'
  const [rows, canDismiss] = await Promise.all([
    ctx.queries.ask(ListReorderSuggestions, STATUS[status] ? { status: status as 'open' | 'done' | 'dismissed' } : {}),
    ctx.can('purchase.requisition.update'),
  ])
  return respond.view('purchase::reorder/index', {
    status,
    tabs: Object.entries(STATUS).map(([key, s]) => ({
      label: s.text,
      active: key === status,
      href: `${ctx.url('reorder.index')}?status=${key}`,
    })),
    canDismiss,
    rows: rows.map((s) => ({
      id: s.id,
      product: s.variantName,
      code: s.variantCode,
      qty: trQty(s.qty),
      origin: s.originRef,
      times: s.timesSuggested,
      target: `${s.targetType === 'order' ? __('Sipariş') : __('Talep')} ${s.targetNo}`,
      targetUrl:
        s.targetType === 'order'
          ? ctx.url('orders.show', { id: s.targetId })
          : ctx.url('requisitions.show', { id: s.targetId }),
      updated: dmy(s.updatedAt),
      open: s.status === 'open',
      badge: STATUS[s.status] ?? { text: s.status, variant: 'neutral' },
      dismissUrl: ctx.url('reorder.dismiss', { id: s.id }),
    })),
  })
}

export async function dismiss(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(DismissReorderSuggestion, { id: ctx.params.id! })
  return respond.redirect(ctx.url('reorder.index'))
}
