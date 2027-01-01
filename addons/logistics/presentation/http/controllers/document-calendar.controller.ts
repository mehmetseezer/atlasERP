/** Nakliye · Belgeler: takvim ekranı (üreten: atlas make:entity). */
import { localDate, monthGrid, respond, shiftMonth, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListDocuments, DocumentMachine, DocumentOwnerOptions } from '../../../contracts/index.ts'
import { documentViews } from './document.controller.ts'

const PREFIX = 'documents'
/** Bu ay: YYYY-AA; geçersiz değer yok sayılır. */
const monthOf = (value: unknown, today: string) => (typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : today.slice(0, 7))

export async function calendar(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, canCreate] = await Promise.all([ctx.queries.ask(ListDocuments, {}), ctx.can('logistics.document.create')])
  const today = localDate(new Date())
  const month = monthOf(ctx.query.month, today)
  const days = monthGrid(month)
  const rows = all.filter((d) => !!d.validTo && d.validTo >= days[0]! && d.validTo <= days.at(-1)!)
  const href = (m: string) => `${ctx.url(`${PREFIX}.calendar`)}?month=${m}`
  return respond.view('logistics::documents/calendar', {
    month,
    days,
    today,
    items: rows.map((d) => ({
      date: d.validTo,
      title: d.title,
      href: ctx.url(`${PREFIX}.show`, { id: d.id }),
      tag: DocumentOwnerOptions.find((o) => o.value === d.owner)?.label ?? '',
      // İlk durumdan çıkan kayıt soluk görünür.
      done: d.status !== DocumentMachine.initial,
    })),
    count: rows.filter((d) => d.validTo!.startsWith(month)).length,
    canCreate,
    views: documentViews(ctx, 'calendar'),
    links: { create: ctx.url(`${PREFIX}.new`), previous: href(shiftMonth(month, -1)), next: href(shiftMonth(month, 1)), today: href(today.slice(0, 7)) },
  })
}
