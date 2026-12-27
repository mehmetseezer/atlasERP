/** Sabit kıymetler · Kıymet etiketleri: tek kart, sınıf ya da yer için yazdırılabilir çizgi kodlu etiketler. */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListAssets, ListClasses, ListLocations } from '../../../contracts/index.ts'
import { code128 } from '../code128.ts'
import { str } from '../form-errors.ts'

const MAX = 500

export async function print(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [assets, classes, locations] = await Promise.all([
    ctx.queries.ask(ListAssets, {}),
    ctx.can('assets.asset-class.read').then((ok) => (ok ? ctx.queries.ask(ListClasses, {}) : [])),
    ctx.can('assets.location.read').then((ok) => (ok ? ctx.queries.ask(ListLocations, {}) : [])),
  ])
  const [id, classId, locationId] = [str(ctx.query.id), str(ctx.query.classId), str(ctx.query.locationId)]
  const found = assets.filter(
    (a) => a.status !== 'disposed' && (id ? a.id === id : (!classId || a.classId === classId) && (!locationId || a.locationId === locationId))
  )
  return respond.view('assets::assets/labels', {
    single: !!id,
    filters: { classId, locationId },
    options: {
      classId: classes.map((c) => ({ value: c.id, label: c.name })),
      locationId: locations.map((l) => ({ value: l.id, label: l.name })),
    },
    more: found.length > MAX ? __('İlk {MAX} etiket gösteriliyor; sınıf ya da yer seçerek daraltın.', { MAX }) : '',
    labels: found.slice(0, MAX).map((a) => {
      const text = a.barcode || a.code
      return { name: a.name, code: a.code, text, bars: code128(text) ?? null }
    }),
    links: { self: ctx.url('assets.labels'), back: id ? ctx.url('assets.show', { id }) : ctx.url('assets.index') },
  })
}
