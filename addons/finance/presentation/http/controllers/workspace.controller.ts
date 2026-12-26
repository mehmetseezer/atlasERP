/** Finans · Çalışma alanı: onay bekleyen ve taslak faturalar, vadesi geçen alacak ve borçlar. */
import {
  respond,
  workspaceList,
  type HttpRequestContext,
  type HttpResponse,
  type WorkspaceList,
  type WorkspaceTile,
} from '@atlas/sdk'
import {
  CountOpenBankLines,
  GetInstrumentMaturity,
  ListInvoices,
  ListPartnerBalances,
  ListPayments,
  ListUninvoicedDispatches,
  ListVendorBills,
  type InvoiceDto,
  type PaymentDto,
} from '../../../contracts/index.ts'
import { dmy, trMoney } from '../form-errors.ts'
// atlas:imports


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [canInvoices, canBills, canLedger, canPayments, canCash, canBank, canInstruments] = await Promise.all([
    ctx.can('finance.invoice.read'),
    ctx.can('finance.vendor-bill.read'),
    ctx.can('finance.ledger.read'),
    ctx.can('finance.payment.read'),
    ctx.can('finance.cash.read'),
    ctx.can('finance.bank.read'),
    ctx.can('finance.instrument.read'),
  ])
  const tiles: WorkspaceTile[] = []
  const lists: WorkspaceList[] = []
  const links: Array<{ label: string; href: string }> = []
  const invoiceRow = (route: 'invoices' | 'bills') => (d: InvoiceDto) => ({
    href: ctx.url(`${route}.show`, { id: d.id }),
    cells: [d.number, d.partnerName, dmy(d.invoiceDate), dmy(d.dueDate), `${trMoney(d.totals.payable)} ${d.currencyCode}`],
  })
  const invoiceHeads = ['Fatura', 'Cari', 'Fatura tarihi', 'Vade', '#Tutar']
  if (canLedger) {
    const rows = await ctx.queries.ask(ListPartnerBalances, {})
    let receivable = 0n
    let payable = 0n
    for (const r of rows) {
      const minor = BigInt(r.overdue.replace('.', '').replace(/^(-?)0+(?=\d)/, '$1'))
      if (minor > 0n) receivable += minor
      else payable -= minor
    }
    const text = (v: bigint) => trMoney(`${v / 100n}.${(v % 100n).toString().padStart(2, '0')}`)
    tiles.push(
      { title: 'Vadesi geçen alacak (TRY)', value: text(receivable), icon: 'ti ti-alert-triangle', href: '#receivable', alert: receivable > 0n },
      { title: 'Vadesi geçen borç (TRY)', value: text(payable), icon: 'ti ti-calendar-due', href: '#payable', alert: payable > 0n }
    )
    const overdue = (sign: 1 | -1) => rows.filter((r) => Number(r.overdue) * sign > 0).sort((a, b) => (Number(b.overdue) - Number(a.overdue)) * sign)
    const row = (r: (typeof rows)[number]) => ({
      href: ctx.url('partners.show', { id: r.partnerId }),
      cells: [r.partnerName, dmy(r.lastDate), trMoney(r.balance.replace('-', '')), trMoney(r.overdue.replace('-', ''))],
    })
    const heads = ['Cari', 'Son hareket', '#Bakiye (TRY)', '#Vadesi geçen (TRY)']
    lists.push(
      workspaceList('receivable', 'Vadesi geçen alacaklar', heads, overdue(1), row, { more: ctx.url('aging.index'), empty: 'Vadesi geçen alacak yok.' }),
      workspaceList('payable', 'Vadesi geçen borçlar', heads, overdue(-1), row, { more: `${ctx.url('aging.index')}?side=payable`, empty: 'Vadesi geçen borç yok.' })
    )
  }
  if (canInvoices) {
    const href = ctx.url('invoices.index')
    const docs = await ctx.queries.ask(ListInvoices, { type: 'sale' })
    const pending = docs.filter((d) => d.status === 'pending_approval')
    const drafts = docs.filter((d) => d.status === 'draft')
    tiles.push({ title: 'Onay bekleyen satış faturası', value: String(pending.length), icon: 'ti ti-clock', href: '#pending', highlight: pending.length > 0 })
    lists.push(
      workspaceList('pending', 'Onay bekleyen faturalar', invoiceHeads, pending, invoiceRow('invoices'), { more: `${href}?status=pending_approval`, empty: 'Onay bekleyen satış faturası yok.' }),
      workspaceList('drafts', 'Taslak satış faturaları', invoiceHeads, drafts, invoiceRow('invoices'), { more: `${href}?status=draft`, empty: 'Taslak satış faturası yok.' })
    )
    const dispatches = await ctx.queries.ask(ListUninvoicedDispatches, {})
    if (dispatches.available && dispatches.dueDays > 0)
      tiles.push({
        title: `${dispatches.dueDays} günü geçen faturasız sevk`,
        value: String(dispatches.overdueCount),
        icon: 'ti ti-truck-delivery',
        href: ctx.url('reports.dispatches'),
        alert: dispatches.overdueCount > 0,
      })
    links.push({ label: 'Satış faturaları', href })
  }
  if (canBills) {
    const href = ctx.url('bills.index')
    const drafts = (await ctx.queries.ask(ListVendorBills, { excludeReturns: true })).filter((d) => d.status === 'draft')
    lists.push(workspaceList('bills', 'Taslak alış faturaları', invoiceHeads, drafts, invoiceRow('bills'), { more: `${href}?status=draft`, empty: 'Taslak alış faturası yok.' }))
    links.push({ label: 'Alış faturaları', href })
  }
  if (canInvoices || canBills) links.push({ label: 'İade faturaları', href: ctx.url('returns.index') })
  if (canLedger) links.push({ label: 'Cari hesaplar', href: ctx.url('partners.index') }, { label: 'Yaşlandırma', href: ctx.url('aging.index') })
  if (canPayments) {
    for (const [direction, route, label, title] of [
      ['in', 'receipts', 'Tahsilatlar', 'tahsilat'],
      ['out', 'payments', 'Ödemeler', 'ödeme'],
    ] as const) {
      const href = ctx.url(`${route}.index`)
      const open = (await ctx.queries.ask(ListPayments, { direction })).filter((d) => Number(d.residual) > 0)
      const row = (d: PaymentDto) => ({
        href: ctx.url(`${route}.show`, { id: d.id }),
        cells: [d.number, d.partnerName, dmy(d.date), `${trMoney(d.amount)} ${d.currencyCode}`, `${trMoney(d.residual)} ${d.currencyCode}`],
      })
      lists.push(
        workspaceList(route, `Dağıtılmamış ${title}`, ['Belge', 'Cari', 'Tarih', '#Tutar', '#Dağıtılmamış'], open, row, { more: `${href}?open=1`, empty: `Dağıtılmamış ${title} yok.` })
      )
      links.push({ label, href })
    }
  }
  if (canInstruments) {
    const { states, buckets } = await ctx.queries.ask(GetInstrumentMaturity, {})
    const bounced = states.find((s) => s.direction === 'received' && s.state === 'bounced')?.count ?? 0
    const near = buckets.find((b) => b.key === 'd7')!
    tiles.push({
      title: '7 gün içinde vadesi gelen çek/senet',
      value: String(near.receivable.count + near.payable.count),
      icon: 'ti ti-calendar-due',
      href: ctx.url('reports.instruments'),
    })
    if (bounced)
      tiles.push({ title: 'Karşılıksız çek/senet', value: String(bounced), icon: 'ti ti-alert-triangle', href: `${ctx.url('instruments.index')}?state=bounced`, alert: true })
    links.push({ label: 'Çek ve senet portföyü', href: ctx.url('instruments.index') })
  }
  if (canCash) links.push({ label: 'Kasalar', href: ctx.url('cashboxes.index') })
  if (canBank) links.push({ label: 'Banka hesapları', href: ctx.url('bank-accounts.index') })
  if (await ctx.can('finance.bank.reconcile')) {
    const open = await ctx.queries.ask(CountOpenBankLines, {})
    const href = ctx.url('bank-statements.index')
    tiles.push({ title: 'Eşleşmeyen banka satırı', value: String(open), icon: 'ti ti-file-import', href })
    links.push({ label: 'Banka ekstreleri', href })
  }
  // atlas:tiles
  return respond.view('finance::workspace', {
    workspace: {
      title: 'Finans',
      groups: [
        {
          caption: 'Kayıt',
          items: [
            ...((await ctx.can('finance.invoice.create')) ? [{ text: 'Yeni satış faturası', icon: 'ti ti-plus', variant: 'primary', href: ctx.url('invoices.new') }] : []),
            ...((await ctx.can('finance.payment.create')) ? [{ text: 'Yeni tahsilat', icon: 'ti ti-cash', href: ctx.url('receipts.new') }] : []),
          ],
        },
      ],
      tiles,
      lists,
      charts: [...(canLedger ? [{ title: 'Alacak yaşlandırma', type: 'treemap', table: { src: ctx.url('aging.index'), label: 'Cari' } }, { title: 'Borç yaşlandırma', type: 'treemap', table: { src: `${ctx.url('aging.index')}?side=payable`, label: 'Cari' } }] : []), ...(canCash ? [{ title: 'Kasa giriş ve çıkışı', type: 'column', table: { src: ctx.url('reports.cash'), label: 'Gün', values: ['Giriş', 'Çıkış'] } }] : []), ...(canInstruments ? [{ title: 'Çek ve senet vadeleri', type: 'column', table: { src: ctx.url('reports.instruments'), label: 'Vade', values: ['Tahsil edilecek', 'Ödenecek'] } }] : [])],
      links: links.length ? [{ title: 'Kayıtlar', links }] : [],
      empty: { title: 'Görüntülenecek finans kaydı yok', description: 'Rolünüzde fatura veya cari hesap izni yok.' },
    },
  })
}
