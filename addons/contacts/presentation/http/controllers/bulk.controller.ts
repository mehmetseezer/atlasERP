/** Cari listelerinde toplu güncelleme (ADR-0023): seçilen her cari kendi işleminde, tekli komutla değişir. */
import { translated } from '@atlas/kernel'
import { bulkPicks, listState, respond, runBulk, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetPartner, PatchPartner, type PartnerChanges } from '../../../contracts/index.ts'
import { formFailure, str } from '../form-errors.ts'

/** Boş seçim "değiştirme", bu değer "boşalt" demektir. */
export const CLEAR = 'clear'
const FIELDS = ['groupId', 'salesRepUserId', 'paymentTermCustomerId', 'paymentTermSupplierId'] as const
const LISTS = { customer: 'partners.customers', supplier: 'partners.suppliers', prospect: 'partners.prospects' } as const
const LABELS = translated({
  changes: 'Değişiklik',
  groupId: 'Cari grubu',
  salesRepUserId: 'Satış temsilcisi',
  paymentTermCustomerId: 'Satışta ödeme koşulu',
  paymentTermSupplierId: 'Alışta ödeme koşulu',
  segmentIds: 'Segment',
})

/** Listenin süzgeci: ortak anahtarlar, cari rolü, pasifler, segment ve grup. */
export function partnerListState(query: Readonly<Record<string, unknown>>, role?: string): string {
  const out = new URLSearchParams(listState(query))
  for (const key of ['inactive', 'segment', 'group']) if (str(query[key])) out.set(key, str(query[key]).slice(0, 64))
  if (role) out.set('role', role)
  return out.toString()
}

function changesOf(body: Readonly<Record<string, unknown>>): PartnerChanges {
  const changes: Record<string, string | null> = {}
  for (const key of FIELDS) {
    const value = str(body[key])
    if (value) changes[key] = value === CLEAR ? null : value
  }
  for (const key of ['addSegmentId', 'removeSegmentId']) if (str(body[key])) changes[key] = str(body[key])
  return changes as PartnerChanges
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const query = Object.fromEntries(new URLSearchParams(str(ctx.body.back)))
  const role = str(query.role) as keyof typeof LISTS
  const back = new URLSearchParams(partnerListState(query))
  const changes = changesOf(ctx.body)
  const show = (failed: ReadonlyArray<{ label: string; href: string; message: string }>, done: number, message = '') =>
    respond.view(
      'contacts::partners/bulk',
      { done, failed, message, links: { index: `${ctx.url(LISTS[role] ?? 'partners.index')}${back.size ? `?${back}` : ''}` } },
      done ? 200 : 422
    )
  let result
  try {
    result = await runBulk(bulkPicks(ctx.body), (p) => ctx.commands.dispatch(PatchPartner, { ...p, changes }), LABELS)
  } catch (error) {
    return show([], 0, formFailure(error).message)
  }
  const { done, failed } = result
  if (done) back.set('done', String(done))
  if (!failed.length) return respond.redirect(`${ctx.url(LISTS[role] ?? 'partners.index')}?${back}`)
  const label = (id: string) => ctx.queries.ask(GetPartner, { id }).then((p) => `${p.code} · ${p.name}`, () => id)
  return show(
    await Promise.all(failed.map(async (f) => ({ message: f.message, label: await label(f.id), href: ctx.url('partners.show', { id: f.id }) }))),
    done
  )
}
