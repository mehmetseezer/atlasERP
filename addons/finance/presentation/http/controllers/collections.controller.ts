/** Finans · Tahsilat takibi (ADR-0081): vadesi geçmiş alacağı olan müşteriler, önce bugün aranacaklar. */
import { __ } from '@atlas/kernel'
import { respond, sumDecimals, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListCollections, type CollectionRowDto } from '../../../contracts/index.ts'
import { dmy, str, trMoney } from '../form-errors.ts'
import { COLLECTION_STATE, noteText } from '../signals.ts'

const SHOW: Record<string, (r: CollectionRowDto) => boolean> = {
  today: (r) => r.needsCall,
  promised: (r) => r.state === 'promised',
  disputed: (r) => r.state === 'disputed',
  all: () => true,
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, canNote] = await Promise.all([ctx.queries.ask(ListCollections, {}), ctx.can('finance.collection.manage')])
  const show = SHOW[str(ctx.query.show)] ? str(ctx.query.show) : 'today'
  const base = ctx.url('collections.index')
  const count = (key: string) => rows.filter(SHOW[key]!).length
  const label: Record<string, string> = { today: __('Bugün aranacak'), promised: __('Söz verenler'), disputed: __('İtiraz edenler'), all: __('Gecikenlerin tümü') }
  const broken = rows.filter((r) => r.state === 'broken')
  const promised = rows.filter((r) => r.state === 'promised')
  return respond.view('finance::partners/collections', {
    canNote,
    active: label[show],
    views: Object.keys(SHOW).map((key) => ({ label: `${label[key]} (${count(key)})`, href: `${base}?show=${key}`, active: key === show })),
    any: rows.length > 0,
    tiles: [
      { title: __('Bugün aranacak müşteri'), value: String(count('today')), icon: 'ti ti-phone', href: `${base}?show=today`, ...(count('today') ? { color: 'amber' } : {}) },
      { title: __('Vadesi geçen alacak (TRY)'), value: trMoney(sumDecimals(rows.map((r) => r.overdue))), icon: 'ti ti-alert-triangle', href: `${base}?show=all`, trendLabel: __('{count} müşteri', { count: rows.length }) },
      { title: __('Tutulmayan söz (TRY)'), value: trMoney(sumDecimals(broken.map((r) => r.last!.promiseAmount))), icon: 'ti ti-clock-x', trendLabel: __('{count} müşteri', { count: broken.length }), ...(broken.length ? { color: 'rose' } : {}) },
      { title: __('Günü beklenen söz (TRY)'), value: trMoney(sumDecimals(promised.map((r) => r.last!.promiseAmount))), icon: 'ti ti-clock-check', href: `${base}?show=promised`, trendLabel: __('{count} müşteri', { count: promised.length }) },
    ],
    rows: rows.filter(SHOW[show]!).map((r) => ({
      name: r.partnerName || r.partnerId,
      code: r.partnerCode,
      phone: r.phone,
      tel: r.phone.replace(/[^\d+]/g, ''),
      overdue: trMoney(r.overdue),
      unapplied: Number(r.unapplied) > 0 ? trMoney(r.unapplied) : '',
      days: r.oldestDays,
      badge: COLLECTION_STATE[r.state],
      last: r.last ? noteText(r.last) : '',
      lastDate: r.last ? dmy(r.last.date) : '',
      lastNote: r.last && r.last.result !== 'reminded' ? r.last.note : '',
      next: r.last ? dmy(r.last.followUpOn) : '',
      href: ctx.url('partners.show', { id: r.partnerId }),
    })),
    links: { aging: ctx.url('aging.index') },
  })
}
