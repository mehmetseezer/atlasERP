/** Satın alma · Çalışma alanı (Modül Kitapçığı 15.7): bekleyen işler, sekmeli listeler ve kısayollar. */
import {
  localDate,
  respond,
  workspaceList,
  workspacePeriod,
  type HttpRequestContext,
  type HttpResponse,
  type WorkspaceList,
  type WorkspaceTile,
} from '@atlas/sdk'
import {
  ListAgreements,
  ListMatchExceptions,
  ListPurchaseOrders,
  ListPurchaseRequisitions,
  ListReorderSuggestions,
  type PurchaseOrderDto,
  type PurchaseRequisitionDto,
} from '../../../contracts/index.ts'
import { dmy, trMoney } from '../form-errors.ts'
// atlas:imports

const DAY = 86_400_000

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: WorkspaceTile[] = []
  const lists: WorkspaceList[] = []
  const links: Array<{ label: string; href: string }> = []
  const today = localDate(new Date())
  const { filter, from } = workspacePeriod(ctx.query.period, today)
  const recent = (date: string) => !from || date >= from
  const [canRequisitions, canApprove, canOrder, canAgreements, canOrders, canReport] = await Promise.all([
    ctx.can('purchase.requisition.read'),
    ctx.can('purchase.requisition.approve'),
    ctx.can('purchase.order.create'),
    ctx.can('purchase.agreement.read'),
    ctx.can('purchase.order.read'),
    ctx.can('purchase.report.read'),
  ])

  if (canOrders) {
    const href = ctx.url('orders.index')
    const orders = (await ctx.queries.ask(ListPurchaseOrders, {})).filter((o) => recent(o.orderDate))
    const open = orders.filter((o) => o.status === 'confirmed' && o.receiptStatus !== 'full').sort((a, b) => (a.expectedDate || '9').localeCompare(b.expectedDate || '9'))
    const late = open.filter((o) => o.expectedDate && o.expectedDate < today)
    const pending = orders.filter((o) => o.status === 'pending_approval')
    const daysLate = (o: PurchaseOrderDto) => String(Math.round((Date.parse(today) - Date.parse(o.expectedDate)) / DAY))
    const row = (o: PurchaseOrderDto, last: string) => ({
      href: ctx.url('orders.show', { id: o.id }),
      cells: [o.number, o.supplierName, dmy(o.expectedDate), last, `${trMoney(o.totals.total)} ${o.currencyCode}`],
    })
    tiles.push(
      { title: 'Geciken teslimatlar', value: String(late.length), icon: 'ti ti-truck-delivery', href: '#late', alert: late.length > 0 },
      { title: 'Onay bekleyen siparişler', value: String(pending.length), icon: 'ti ti-hourglass', href: '#pending', highlight: pending.length > 0 },
      { title: 'Teslim bekleyen siparişler', value: String(open.length), icon: 'ti ti-shopping-cart', href: '#open' }
    )
    lists.push(
      workspaceList('late', 'Geciken teslimatlar', ['Sipariş', 'Tedarikçi', 'Beklenen teslim', '#Gecikme (gün)', '#Genel toplam'], late, (o) => row(o, daysLate(o)), {
        more: `${href}?status=confirmed`,
        empty: 'Geciken teslimat yok. Beklenen teslim tarihi geçen siparişler burada görünür.',
      }),
      workspaceList('pending', 'Onay bekleyenler', ['Sipariş', 'Tedarikçi', 'Beklenen teslim', 'Onay nedeni', '#Genel toplam'], pending, (o) => row(o, o.approvalReason), {
        more: `${href}?status=pending_approval`,
        empty: 'Onay bekleyen sipariş yok.',
      }),
      workspaceList('open', 'Teslim bekleyenler', ['Sipariş', 'Tedarikçi', 'Beklenen teslim', 'Teslim alınan', '#Genel toplam'], open, (o) => row(o, o.receiptStatus === 'partial' ? 'Kısmi' : 'Yok'), {
        more: `${href}?status=confirmed`,
        empty: 'Teslim bekleyen sipariş yok.',
      })
    )
    links.push({ label: 'Satın alma siparişleri', href })
  }

  if (canRequisitions) {
    const href = ctx.url('requisitions.index')
    const row = (r: PurchaseRequisitionDto) => ({
      href: ctx.url('requisitions.show', { id: r.id }),
      cells: [r.number, r.requestedByName, r.reason, dmy(r.neededBy), trMoney(r.estimatedTotal)],
    })
    const heads = ['Talep', 'Talep eden', 'Gerekçe', 'İhtiyaç tarihi', '#Tahmini tutar (TRY)']
    const inPeriod = (r: PurchaseRequisitionDto) => recent(localDate(new Date(r.createdAt)))
    if (canApprove) {
      const awaiting = (await ctx.queries.ask(ListPurchaseRequisitions, { awaitingDecision: true })).filter(inPeriod)
      tiles.push({ title: 'Onayımı bekleyen talepler', value: String(awaiting.length), icon: 'ti ti-clipboard-check', href: '#awaiting', highlight: awaiting.length > 0 })
      lists.push(workspaceList('awaiting', 'Onayımı bekleyen talepler', heads, awaiting, row, { more: `${href}?status=awaiting`, empty: 'Onayınızı bekleyen talep yok.' }))
    }
    if (canOrder) {
      const toOrder = (await ctx.queries.ask(ListPurchaseRequisitions, { toOrder: true })).filter(inPeriod)
      tiles.push({ title: 'Siparişe aktarılacak talepler', value: String(toOrder.length), icon: 'ti ti-file-description', href: '#to-order' })
      lists.push(workspaceList('to-order', 'Siparişe aktarılacaklar', heads, toOrder, row, { more: `${href}?status=to-order`, empty: 'Siparişe aktarılacak onaylı talep yok.' }))
    }
    const suggestions = await ctx.queries.ask(ListReorderSuggestions, { status: 'open' })
    links.push({ label: 'Satın alma talepleri', href }, { label: suggestions.length ? `İkmal önerileri (${suggestions.length})` : 'İkmal önerileri', href: ctx.url('reorder.index') })
  }

  if (canOrders) {
    const href = ctx.url('match.index')
    const count = (await ctx.queries.ask(ListMatchExceptions, { status: 'open' })).length
    tiles.push({ title: 'Eşleştirme farkları', value: String(count), icon: 'ti ti-arrows-exchange', href, alert: count > 0 })
  }

  if (canAgreements) {
    // Bitişine 30 gün veya daha az kalan etkin sözleşmeler (Modül Kitapçığı 15.7 çalışma alanı).
    const href = ctx.url('agreements.index')
    const expiring = (await ctx.queries.ask(ListAgreements, { status: 'active' })).filter((a) => a.daysLeft !== null && a.daysLeft <= 30)
    lists.push(
      workspaceList(
        'agreements',
        'Süresi dolacak sözleşmeler',
        ['Sözleşme', 'Tedarikçi', 'Bitiş', '#Kalan gün'],
        expiring,
        (a) => ({ href: ctx.url('agreements.show', { id: a.id }), cells: [a.number, a.supplierName, dmy(a.validTo), String(a.daysLeft)] }),
        { more: `${href}?status=active`, empty: '30 gün içinde süresi dolacak sözleşme yok.' }
      )
    )
    links.push({ label: 'Çerçeve sözleşmeler', href })
  }
  if (canReport) links.push({ label: 'Satın alma raporları', href: ctx.url('reports.index') })
  if (await ctx.can('purchase.supplier-score.read')) links.push({ label: 'Tedarikçi değerlendirme', href: ctx.url('scores.index') })
  if (await ctx.can('purchase.supplier-price.read')) links.push({ label: 'Tedarikçi fiyatları', href: ctx.url('supplier-prices.index') })
  // atlas:tiles
  const report = `${ctx.url('reports.index')}${from ? `?from=${from}&to=${today}` : ''}`
  return respond.view('purchase::workspace', {
    workspace: {
      title: 'Satın alma',
      filter,
      groups: [
        {
          caption: 'Kayıt',
          items: [
            ...(canOrder ? [{ text: 'Yeni sipariş', icon: 'ti ti-plus', variant: 'primary', href: ctx.url('orders.new') }] : []),
            ...((await ctx.can('purchase.requisition.create')) ? [{ text: 'Yeni talep', icon: 'ti ti-file-plus', href: ctx.url('requisitions.new') }] : []),
          ],
        },
      ],
      tiles,
      lists,
      charts: canReport ? [{ title: 'Alım tutarı, tedarikçi bazında', type: 'pareto', table: { src: report, label: 'Tedarikçi', values: ['Tutar (TL, KDV dahil)'] } }] : [],
      links: links.length ? [{ title: 'Kayıtlar', links }] : [],
    },
  })
}
