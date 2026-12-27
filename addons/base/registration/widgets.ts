import { __, numberLocale } from '@atlas/kernel'
import { widgetAlarm, widgetDate, widgetMoney, type WidgetContext, type WidgetRegistry } from '@atlas/sdk'
import { ListApprovalRequests, ListCurrencyRates } from '../contracts/index.ts'

const waiting = (ctx: WidgetContext) => ctx.queries.ask(ListApprovalRequests, { scope: 'to-me' })
const CURRENCIES = ['USD', 'EUR', 'GBP', 'CHF']

/** Ana sayfa bileşenleri (ADR-0035) */
export function registerWidgets(widgets: WidgetRegistry): void {
  widgets.define({
    id: 'approvals',
    kind: 'stat',
    title: 'Onayımı bekleyenler',
    description: 'Kararınızı bekleyen onay talebi sayısı.',
    icon: 'ti ti-clipboard-check',
    permission: 'base.approval.read',
    brief: 'onay bekleyen',
    suggest: 5,
    async load(ctx) {
      const count = (await waiting(ctx)).length
      return { value: String(count), tone: widgetAlarm(count, 'warning'), href: ctx.url('approvals.index') }
    },
  })
  widgets.define({
    id: 'approval-list',
    kind: 'list',
    title: 'Onay kutum',
    description: 'Kararınızı bekleyen belgeler, isteyen kişi ve tutar.',
    icon: 'ti ti-checklist',
    permission: 'base.approval.read',
    suggest: 40,
    load: async (ctx) => ({
      items: (await waiting(ctx)).map((r) => ({
        title: r.title,
        detail: [r.documentNo, r.requestedByName, widgetDate(r.requestedAt)].filter(Boolean).join(' · '),
        href: ctx.url('approvals.show', { id: r.id }),
        ...(r.amount ? { note: `${widgetMoney(r.amount)} ${r.currency ?? ''}`.trim() } : {}),
      })),
      empty: __('Onayınızı bekleyen talep yok.'),
      href: ctx.url('approvals.index'),
    }),
  })
  widgets.define({
    id: 'currency-rates',
    kind: 'list',
    title: 'Döviz kurları',
    description: 'USD, EUR, GBP ve CHF için son döviz alış kuru.',
    icon: 'ti ti-coins',
    permission: 'base.currency.read',
    async load(ctx) {
      const rates = (await ctx.queries.ask(ListCurrencyRates, {})).filter((r) => r.type === 'buying')
      return {
        items: CURRENCIES.flatMap((code) => {
          const rate = rates.find((r) => r.currencyCode === code)
          return rate ? [{ title: code, detail: widgetDate(rate.date), note: Number(rate.rate).toLocaleString(numberLocale(), { minimumFractionDigits: 4, maximumFractionDigits: 4 }) }] : []
        }),
        empty: __('Henüz kur alınmadı.'),
        href: ctx.url('currency-rates.index'),
      }
    },
  })
}
