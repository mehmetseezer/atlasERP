/** e-Belge · Kontrol · Dönem kontrolü: ay kapanmadan bitmesi gereken işler ve belge toplamları. */
import { __, dateLocale } from '@atlas/kernel'
import { localDate, respond, shiftMonth, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetPeriodCheck, type PeriodAmountDto } from '../../../contracts/index.ts'
import { dmy, str, trMoney } from '../form-errors.ts'
import { KIND } from '../labels.ts'
import { workRow } from '../work.ts'

const monthText = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' })
const amountOf = (amounts: readonly PeriodAmountDto[]) => amounts.map((a) => `${trMoney(a.amount)} ${a.currencyCode}`)

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const current = localDate(new Date()).slice(0, 7)
  const asked = str(ctx.query.month)
  const month = /^20\d{2}-(?:0[1-9]|1[0-2])$/.test(asked) ? asked : current
  const p = await ctx.queries.ask(GetPeriodCheck, { month })
  const base = ctx.url('period.show')
  const months = Array.from({ length: 13 }, (_, i) => shiftMonth(current, -i))
  const missing = p.undocumented ?? []
  return respond.view('edocument::period', {
    title: monthText(month),
    views: (months.includes(month) ? months : [month, ...months]).map((m) => ({ label: monthText(m), href: `${base}?month=${m}`, active: m === month })),
    previous: `${base}?month=${shiftMonth(month, -1)}`,
    next: month < current ? `${base}?month=${shiftMonth(month, 1)}` : '',
    empty: p.outgoing.every((o) => !(o.done + o.open + o.rejected + o.cancelled)) && p.incoming.every((i) => !i.total) && !missing.length && !p.drafts,
    ready: !p.open.length && !missing.length && !p.drafts,
    tiles: [
      { title: __('Bitmemiş iş'), value: String(p.open.length), icon: 'ti ti-alert-triangle', href: '#isler', alert: p.open.length > 0 },
      ...(p.drafts === null ? [] : [{ title: __('Kesinleşmemiş fatura'), value: String(p.drafts), icon: 'ti ti-file-description', href: ctx.url('pending.show'), alert: p.drafts > 0 }]),
      ...(p.undocumented === null ? [] : [{ title: __('e-Belgesi olmayan fatura'), value: String(missing.length), icon: 'ti ti-file-alert', href: '#belgesiz', alert: missing.length > 0 }]),
    ],
    outgoing: p.outgoing.map((o) => ({ ...o, label: KIND[o.kind], amounts: amountOf(o.amounts), href: ctx.url(`${o.kind}.index`) })),
    incoming: p.incoming.map((i) => ({ ...i, label: __('Gelen {kind}', { kind: KIND[i.kind] }), amounts: amountOf(i.amounts), href: ctx.url(`inbox-${i.kind}.index`) })),
    rows: p.open.map((i) => workRow(ctx, i)),
    undocumented: missing.map((i) => ({
      number: i.number,
      partner: i.partnerName,
      date: dmy(i.invoiceDate),
      total: `${trMoney(i.total)} ${i.currencyCode}`,
      href: `/finance/${i.type === 'purchase_return' ? 'bills' : 'invoices'}/${i.id}`,
    })),
  })
}
