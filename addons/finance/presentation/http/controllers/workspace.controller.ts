/** Finans · Çalışma alanı: onay bekleyen ve taslak faturalar, vadesi geçen alacak ve borçlar. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CountOpenBankLines,
  GetInstrumentMaturity,
  ListInvoices,
  ListPartnerBalances,
  ListPayments,
  ListUninvoicedDispatches,
  ListVendorBills,
} from '../../../contracts/index.ts'
import { trMoney } from '../form-errors.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  alert?: boolean
}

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
  const tiles: Tile[] = []
  const links: Array<{ label: string; href: string }> = []
  if (canInvoices) {
    const docs = await ctx.queries.ask(ListInvoices, { type: 'sale' })
    tiles.push({
      title: 'Taslak satış faturası',
      value: String(docs.filter((d) => d.status === 'draft').length),
      icon: 'ti ti-file-invoice',
      href: `${ctx.url('invoices.index')}?status=draft`,
    })
    tiles.push({
      title: 'Onay bekleyen satış faturası',
      value: String(docs.filter((d) => d.status === 'pending_approval').length),
      icon: 'ti ti-clock',
      href: `${ctx.url('invoices.index')}?status=pending_approval`,
    })
    const dispatches = await ctx.queries.ask(ListUninvoicedDispatches, {})
    if (dispatches.available && dispatches.dueDays > 0)
      tiles.push({
        title: `${dispatches.dueDays} günü geçen faturasız sevk`,
        value: String(dispatches.overdueCount),
        icon: 'ti ti-truck-delivery',
        href: ctx.url('reports.dispatches'),
        alert: dispatches.overdueCount > 0,
      })
    links.push({ label: 'Satış faturaları', href: ctx.url('invoices.index') })
  }
  if (canBills) {
    const docs = await ctx.queries.ask(ListVendorBills, { excludeReturns: true })
    tiles.push({
      title: 'Taslak alış faturası',
      value: String(docs.filter((d) => d.status === 'draft').length),
      icon: 'ti ti-receipt',
      href: `${ctx.url('bills.index')}?status=draft`,
    })
    links.push({ label: 'Alış faturaları', href: ctx.url('bills.index') })
  }
  if (canInvoices || canBills) links.push({ label: 'İade faturaları', href: ctx.url('returns.index') })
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
    tiles.push({
      title: 'Vadesi geçen alacak (TRY)',
      value: text(receivable),
      icon: 'ti ti-alert-triangle',
      href: ctx.url('aging.index'),
      alert: receivable > 0n,
    })
    tiles.push({
      title: 'Vadesi geçen borç (TRY)',
      value: text(payable),
      icon: 'ti ti-calendar-due',
      href: `${ctx.url('aging.index')}?side=payable`,
      alert: payable > 0n,
    })
    links.push({ label: 'Cari hesaplar', href: ctx.url('partners.index') })
    links.push({ label: 'Yaşlandırma', href: ctx.url('aging.index') })
  }
  if (canPayments) {
    for (const [direction, route, title] of [
      ['in', 'receipts', 'tahsilat'],
      ['out', 'payments', 'ödeme'],
    ] as const) {
      const docs = await ctx.queries.ask(ListPayments, { direction })
      const href = ctx.url(`${route}.index`)
      tiles.push({
        title: `Taslak ${title}`,
        value: String(docs.filter((d) => d.status === 'draft').length),
        icon: 'ti ti-cash',
        href: `${href}?status=draft`,
      })
      tiles.push({
        title: `Dağıtılmamış ${title}`,
        value: String(docs.filter((d) => Number(d.residual) > 0).length),
        icon: 'ti ti-link',
        href: `${href}?open=1`,
      })
      links.push({ label: direction === 'in' ? 'Tahsilatlar' : 'Ödemeler', href })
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
    tiles.push({
      title: 'Karşılıksız çek/senet',
      value: String(bounced),
      icon: 'ti ti-alert-triangle',
      href: `${ctx.url('instruments.index')}?state=bounced`,
      alert: bounced > 0,
    })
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
    charts: [...(canLedger ? [{ title: 'Alacak yaşlandırma', type: 'treemap', table: { src: ctx.url('aging.index'), label: 'Cari' } }, { title: 'Borç yaşlandırma', type: 'treemap', table: { src: `${ctx.url('aging.index')}?side=payable`, label: 'Cari' } }] : []), ...(canCash ? [{ title: 'Kasa giriş ve çıkışı', type: 'column', table: { src: ctx.url('reports.cash'), label: 'Gün', values: ['Giriş', 'Çıkış'] } }] : []), ...(canInstruments ? [{ title: 'Çek ve senet vadeleri', type: 'column', table: { src: ctx.url('reports.instruments'), label: 'Vade', values: ['Tahsil edilecek', 'Ödenecek'] } }] : [])],
    tiles,
    sideLinks: links.length ? [{ title: 'Kayıtlar', links }] : [],
  })
}
