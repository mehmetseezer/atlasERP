/** Satın alma · Eşleştirme farkları (Modül Kitapçığı 15.7 "Eşleştirme"): liste, kabul ve ret. */
import { __, translated } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListMatchExceptions, ResolveMatchException, type MatchStatusDto } from '../../../contracts/index.ts'
import { dmy, formFailure, str, trPrice, trQty, type FormFailure } from '../form-errors.ts'

const STATUS: Record<string, { text: string; variant: string }> = translated({
  open: { text: 'Açık', variant: 'warning' },
  accepted: { text: 'Kabul edildi', variant: 'success' },
  rejected: { text: 'Reddedildi', variant: 'danger' },
  void: { text: 'Fatura iptal', variant: 'neutral' },
})
const TYPE: Record<string, string> = translated({ price: 'Fiyat', qty: 'Miktar' })

async function page(ctx: HttpRequestContext, extra: { saved?: string; failure?: FormFailure }, status?: number) {
  const filter = str(ctx.query.status) || 'open'
  const rows = await ctx.queries.ask(ListMatchExceptions, filter === 'all' ? {} : { status: filter as MatchStatusDto })
  const canResolve = await ctx.can('purchase.match.resolve')
  return respond.view(
    'purchase::match/index',
    {
      ...gridPage(
        ctx.query,
        rows.map((e) => ({
          id: e.id,
          version: e.version,
          orderNo: e.orderNo,
          orderUrl: ctx.url('orders.show', { id: e.orderId }),
          supplier: e.supplierName,
          line: `${e.lineSequence} · ${e.description}`,
          code: e.variantCode,
          billNo: e.billNo,
          type: TYPE[e.type] ?? e.type,
          expected: e.type === 'price' ? `${trPrice(e.expected)} ${e.currencyCode}` : trQty(e.expected),
          actual: e.type === 'price' ? `${trPrice(e.actual)} ${e.currencyCode}` : trQty(e.actual),
          date: dmy(e.createdAt),
          note: e.note,
          open: e.status === 'open',
          badge: STATUS[e.status] ?? { text: e.status, variant: 'neutral' },
        })),
        [
          { value: 'orderNo', label: __('Sipariş') },
          { value: 'supplier', label: __('Tedarikçi') },
          { value: 'billNo', label: __('Fatura') },
          { value: 'code', label: __('Ürün kodu') },
        ]
      ),
      canResolve,
      filter,
      filters: [
        { label: __('Açık'), href: `${ctx.url('match.index')}?status=open`, active: filter === 'open' },
        { label: __('Kabul edilen'), href: `${ctx.url('match.index')}?status=accepted`, active: filter === 'accepted' },
        { label: __('Reddedilen'), href: `${ctx.url('match.index')}?status=rejected`, active: filter === 'rejected' },
        { label: __('Tümü'), href: `${ctx.url('match.index')}?status=all`, active: filter === 'all' },
      ],
      links: { resolve: (id: string) => ctx.url('match.resolve', { id }) },
      ...extra,
    },
    status
  )
}

export const index = (ctx: HttpRequestContext): Promise<HttpResponse> =>
  page(
    ctx,
    str(ctx.query.saved) ? { saved: str(ctx.query.saved) === 'accept' ? __('Fark kabul edildi.') : __('Fark reddedildi.') } : {}
  )

export async function resolve(ctx: HttpRequestContext): Promise<HttpResponse> {
  const decision = str(ctx.body.decision) === 'reject' ? 'reject' : 'accept'
  const note = str(ctx.body.note).trim()
  try {
    await ctx.commands.dispatch(ResolveMatchException, {
      id: ctx.params.id!,
      version: Number(ctx.body.version) || 1,
      decision,
      ...(note ? { note } : {}),
    })
    return respond.redirect(`${ctx.url('match.index')}?saved=${decision}`)
  } catch (error) {
    return page(ctx, { failure: formFailure(error) }, 422)
  }
}
