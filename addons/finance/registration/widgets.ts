import { __ } from '@atlas/kernel'
import { sumDecimals, widgetAlarm, widgetMoney, type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { GetAgingReport, GetInstrumentMaturity, ListBankAccounts, ListCashboxes, ListInvoices } from '../contracts/index.ts'

type Side = 'receivable' | 'payable'
const aging = (ctx: WidgetContext, side: Side) => ctx.queries.ask(GetAgingReport, { side })
const agingHref = (ctx: WidgetContext, side: Side) => `${ctx.url('aging.index')}${side === 'payable' ? '?side=payable' : ''}`

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  widgets.action({ label: 'Yeni fatura', route: 'invoices.new', order: 20 })
  const ledger = 'finance.ledger.read'
  for (const [side, id, suggest] of [
    ['receivable', 'receivable', 12],
    ['payable', 'payable', 14],
  ] as const) {
    widgets.define({
      id: `overdue-${id}`,
      kind: 'stat',
      title: side === 'receivable' ? 'Vadesi geçen alacak (TRY)' : 'Vadesi geçen borç (TRY)',
      description: side === 'receivable' ? 'Müşterilerden vadesi geçmiş açık fatura toplamı.' : 'Tedarikçilere vadesi geçmiş açık fatura toplamı.',
      icon: side === 'receivable' ? 'ti ti-alert-triangle' : 'ti ti-calendar-due',
      permission: ledger,
      suggest,
      async load(ctx) {
        const { totals, rows } = await aging(ctx, side)
        const late = rows.filter((r) => Number(r.overdue) > 0).length
        return { value: widgetMoney(totals.overdue), note: __('{late} cari', { late }), tone: widgetAlarm(late, 'danger'), href: agingHref(ctx, side) }
      },
    })
    widgets.define({
      id: `aging-${id}`,
      kind: 'chart',
      title: side === 'receivable' ? 'Alacak yaşlandırması (TRY)' : 'Borç yaşlandırması (TRY)',
      description: side === 'receivable' ? 'Açık alacak tutarının gecikme gününe göre dağılımı.' : 'Açık borç tutarının gecikme gününe göre dağılımı.',
      icon: 'ti ti-chart-bar',
      permission: ledger,
      ...(side === 'receivable' ? { suggest: 12 } : {}),
      async load(ctx) {
        const { totals: t } = await aging(ctx, side)
        const items = [
          [__('Vadesi gelmemiş'), t.notDue],
          [__('1–30 gün'), t.d30],
          [__('31–60 gün'), t.d60],
          [__('61–90 gün'), t.d90],
          [__('90 günden fazla'), t.over90],
        ] as const
        return {
          look: 'bar',
          items: Number(t.total) ? items.map(([label, value]) => ({ label, value: Number(value), text: widgetMoney(value) })) : [],
          empty: side === 'receivable' ? __('Açık alacak yok.') : __('Açık borç yok.'),
          href: agingHref(ctx, side),
        }
      },
    })
  }
  widgets.define({
    id: 'late-customers',
    kind: 'list',
    title: 'Vadesi geçen müşteriler',
    description: 'En yüksek gecikmiş alacağı olan cariler ve gecikme günü.',
    icon: 'ti ti-users',
    permission: ledger,
    load: async (ctx) => ({
      items: (await aging(ctx, 'receivable')).rows
        .filter((r) => Number(r.overdue) > 0)
        .sort((a, b) => Number(b.overdue) - Number(a.overdue))
        .map((r) => ({ title: r.partnerName, detail: __('{oldestDays} gün gecikme', { oldestDays: r.oldestDays }), href: ctx.url('partners.show', { id: r.partnerId }), note: widgetMoney(r.overdue), late: true })),
      empty: __('Vadesi geçen alacak yok.'),
      href: agingHref(ctx, 'receivable'),
    }),
  })
  widgets.define({
    id: 'balances',
    kind: 'list',
    title: 'Kasa ve banka bakiyeleri',
    description: 'Etkin kasa ve banka hesaplarının güncel bakiyesi.',
    icon: 'ti ti-wallet',
    permission: 'finance.cash.read',
    suggest: 20,
    async load(ctx) {
      const cash = (await ctx.queries.ask(ListCashboxes, {})).map((c) => ({ title: c.name, detail: __('Kasa'), href: ctx.url('cashboxes.show', { id: c.id }), note: `${widgetMoney(c.balance)} ${c.currencyCode}` }))
      const banks = (await ctx.can('finance.bank.read')) ? await ctx.queries.ask(ListBankAccounts, {}) : []
      return {
        items: [
          ...cash,
          // Bakiyeyi görme izni yoksa hesap da gösterilmez.
          ...banks.flatMap((b) => (b.balance === null ? [] : [{ title: b.name, detail: __('Banka'), href: ctx.url('bank-accounts.show', { id: b.id }), note: `${widgetMoney(b.balance)} ${b.currencyCode}` }])),
        ],
        empty: __('Etkin kasa ya da banka hesabı yok.'),
        href: ctx.url('cashboxes.index'),
      }
    },
  })
  widgets.define({
    id: 'draft-invoices',
    kind: 'stat',
    title: 'Taslak satış faturası',
    description: 'Kesinleştirilmeyi bekleyen satış faturaları.',
    icon: 'ti ti-file-invoice',
    permission: 'finance.invoice.read',
    load: async (ctx) => ({ value: String((await ctx.queries.ask(ListInvoices, { type: 'sale', status: 'draft' })).length), href: `${ctx.url('invoices.index')}?status=draft` }),
  })
  widgets.define({
    id: 'instruments-due',
    kind: 'stat',
    title: '7 gün içinde vadesi gelen çek/senet',
    description: 'Tahsil edilecek ve ödenecek evrak sayısı ve tutarı.',
    icon: 'ti ti-calendar-due',
    permission: 'finance.instrument.read',
    async load(ctx) {
      const near = (await ctx.queries.ask(GetInstrumentMaturity, {})).buckets.find((b) => b.key === 'd7')
      const sides = near ? [near.receivable, near.payable] : []
      const count = sides.reduce((n, s) => n + s.count, 0)
      return { value: String(count), note: __('{amount} TRY', { amount: widgetMoney(sumDecimals(sides.map((s) => s.amount))) }), tone: widgetAlarm(count, 'warning'), href: ctx.url('reports.instruments') }
    },
  })
}
