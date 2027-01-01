/**
 * Stok yönetimi · Mobil sayım: raf okutulur, sonra raftaki ürünler. El terminalinin okuyucusu kodu alana yazıp
 * Enter'a basar; bu yüzden akış düz form gönderimleridir. Beklenen miktar sayana gösterilmez.
 */
import { ConflictError, __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetCount, ListLocations, ListStockProducts, ResolveScan, SaveCountEntries, type CountDto, type LocationDto } from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { ownerNames } from '../owners.ts'

interface Product {
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly tracking: 'none' | 'lot' | 'serial'
  readonly uomCode: string
  readonly lotCode: string
  readonly lineId: string
  /** Başkasının malıysa sahibi */
  readonly ownerName: string
  readonly qty: string
  /** Bu rafta daha önce sayılan miktar */
  readonly counted: string
}
interface State {
  readonly location?: LocationDto | undefined
  readonly product?: Product | undefined
  readonly each?: boolean
  readonly failure?: FormFailure
  readonly saved?: string
}

const linesOf = (doc: CountDto, locationId: string, variantId: string, lotCode: string) =>
  doc.lines.filter((l) => l.locationId === locationId && l.variantId === variantId && (l.lotCode ?? '') === lotCode)

/** Aynı rafta aynı ürün birden çok sahibin olabilir; listeden açılan satır (`lineId`) hangisinin sayıldığını söyler. */
function lineOf(doc: CountDto, locationId: string, variantId: string, lotCode: string, lineId = '') {
  const found = linesOf(doc, locationId, variantId, lotCode)
  if (found.length < 2) return found[0]
  const line = found.find((l) => l.id === lineId)
  if (!line) throw new ConflictError(__('Bu rafta aynı ürünün birden çok sahibi var; hangisini saydığınızı aşağıdaki listeden seçin.'))
  return line
}

/** Satıştan kalkmış ürün seçim listesinde yoktur ama rafta sayılabilir; bilgisi sayım satırından gelir. */
async function productOf(ctx: HttpRequestContext, doc: CountDto, variantId: string) {
  if (!variantId) return undefined
  const listed = (await ctx.queries.ask(ListStockProducts, {})).find((x) => x.variantId === variantId)
  if (listed) return { code: listed.code, name: listed.name, tracking: listed.tracking, uomCode: listed.uomCode }
  const line = doc.lines.find((l) => l.variantId === variantId)
  return line && { code: line.variantCode, name: line.variantName, tracking: line.tracking, uomCode: '' }
}

/** Sayımın kapsadığı lokasyonlar */
async function scope(ctx: HttpRequestContext, doc: CountDto): Promise<LocationDto[]> {
  const all = await ctx.queries.ask(ListLocations, {})
  return all.filter((l) => l.warehouseId === doc.warehouseId && (l.id === doc.locationId || l.path.startsWith(`${doc.locationPath}/`)))
}

function at(ctx: HttpRequestContext, doc: CountDto, params: Record<string, string>): string {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString()
  return `${ctx.url('counts.mobile', { id: doc.id })}${query ? `?${query}` : ''}`
}

async function page(ctx: HttpRequestContext, doc: CountDto, locations: LocationDto[], state: State): Promise<HttpResponse> {
  if (doc.status !== 'in_progress') return respond.redirect(ctx.url('counts.show', { id: doc.id }))
  const { location, each = false } = state
  const nameOf = await ownerNames(ctx, doc.lines)
  return respond.view(
    'stock::counts/mobile',
    {
      doc,
      each,
      location: location ?? null,
      product: state.product ?? null,
      fields: Object.fromEntries(Object.entries(state.failure?.fields ?? {}).map(([k, v]) => [k.split('.').pop()!, v])),
      ...(state.failure ? { failure: state.failure } : {}),
      ...(state.saved ? { saved: state.saved } : {}),
      locations: locations.map((l) => ({ value: l.id, label: l.path, sublabel: l.name })),
      lines: location
        ? doc.lines
            .filter((l) => l.locationId === location.id)
            .map((l) => ({ ...l, ownerName: nameOf(l.ownerId), href: at(ctx, doc, { locationId: location.id, variantId: l.variantId, lotCode: l.lotCode ?? '', lineId: l.id, each: each ? '1' : '' }) }))
        : [],
      links: {
        index: ctx.url('counts.index'),
        count: ctx.url('counts.show', { id: doc.id }),
        self: at(ctx, doc, {}),
        scan: ctx.url('counts.mobile.scan', { id: doc.id }),
        save: ctx.url('counts.mobile.save', { id: doc.id }),
      },
    },
    state.failure ? 422 : 200
  )
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetCount, { id: ctx.params.id! })
  const locations = await scope(ctx, doc)
  const location = locations.find((l) => l.id === ctx.query.locationId)
  const each = flag(ctx.query.each)
  const variantId = str(ctx.query.variantId)
  const lotCode = str(ctx.query.lotCode)
  const p = location ? await productOf(ctx, doc, variantId) : undefined
  const lineId = str(ctx.query.lineId)
  let line: ReturnType<typeof lineOf>
  try {
    line = p && location ? lineOf(doc, location.id, variantId, lotCode, lineId) : undefined
  } catch (error) {
    return page(ctx, doc, locations, { location, each, failure: formFailure(error) })
  }
  const counted = line?.qtyCounted ?? ''
  return page(ctx, doc, locations, {
    location,
    each,
    ...(p
      ? {
          product: {
            variantId,
            variantCode: p.code,
            variantName: p.name,
            tracking: p.tracking,
            uomCode: p.uomCode,
            lotCode,
            lineId,
            ownerName: (await ownerNames(ctx, line ? [line] : []))(line?.ownerId ?? null),
            qty: p.tracking === 'serial' ? '1' : str(ctx.query.qty),
            counted,
          },
        }
      : {}),
    ...(ctx.query.saved ? { saved: str(ctx.query.saved).slice(0, 120) } : {}),
  })
}

/** Raf okutulursa rafa geçilir. Ürün okutulursa miktar sorulur; "her okutma 1" açıksa miktar sorulmadan eklenir. */
export async function scan(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetCount, { id: ctx.params.id! })
  const locations = await scope(ctx, doc)
  const location = locations.find((l) => l.id === ctx.body.locationId)
  const each = flag(ctx.body.each)
  const mode = each ? '1' : ''
  try {
    const found = await ctx.queries.ask(ResolveScan, { code: str(ctx.body.code).trim() })
    if (found.kind === 'location') {
      if (!locations.some((l) => l.id === found.locationId)) throw new ConflictError(__('{path} bu sayımın kapsamında değil.', { path: found.path }))
      return respond.redirect(at(ctx, doc, { locationId: found.locationId, each: mode }))
    }
    if (!location) throw new ConflictError(__('Önce saydığınız rafın barkodunu okutun ya da rafı listeden seçin.'))
    const lotCode = found.lotCode ?? ''
    if (!each || (found.tracking !== 'none' && !lotCode))
      return respond.redirect(at(ctx, doc, { locationId: location.id, variantId: found.variantId, lotCode, each: mode }))
    const line = lineOf(doc, location.id, found.variantId, lotCode)
    if (found.tracking === 'serial' && line?.qtyCounted && Number(line.qtyCounted) > 0) throw new ConflictError(__('{lotCode} seri numarası zaten sayıldı.', { lotCode }))
    // Miktarlar üç ondalıklıdır; toplam bin katı tamsayıyla alınır.
    const total = (Math.round(Number(line?.qtyCounted ?? 0) * 1000) + Math.round(Number(found.qty) * 1000)) / 1000
    await ctx.commands.dispatch(SaveCountEntries, { id: doc.id, entries: [entry(doc, location.id, found.variantId, lotCode, total.toFixed(3))] })
    return respond.redirect(at(ctx, doc, { locationId: location.id, each: mode, saved: `${found.variantCode}${lotCode ? ` · ${lotCode}` : ''}: ${total} ${found.uomCode}` }))
  } catch (error) {
    return page(ctx, doc, locations, { location, each, failure: formFailure(error) })
  }
}

function entry(doc: CountDto, locationId: string, variantId: string, lotCode: string, qtyCounted: string, lineId = '') {
  const line = lineOf(doc, locationId, variantId, lotCode, lineId)
  return line ? { lineId: line.id, qtyCounted } : { variantId, locationId, qtyCounted, ...(lotCode ? { lotCode } : {}) }
}

export async function save(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetCount, { id: ctx.params.id! })
  const locations = await scope(ctx, doc)
  const location = locations.find((l) => l.id === ctx.body.locationId)
  const variantId = str(ctx.body.variantId)
  const lotCode = str(ctx.body.lotCode).trim()
  const lineId = str(ctx.body.lineId)
  const qty = str(ctx.body.qty).trim().replace(',', '.')
  const p = await productOf(ctx, doc, variantId)
  if (!location || !p) return respond.redirect(at(ctx, doc, {}))
  try {
    await ctx.commands.dispatch(SaveCountEntries, { id: doc.id, entries: [entry(doc, location.id, variantId, lotCode, qty, lineId)] })
    return respond.redirect(at(ctx, doc, { locationId: location.id, saved: `${p.code}${lotCode ? ` · ${lotCode}` : ''}: ${qty} ${p.uomCode}`.trim() }))
  } catch (error) {
    const product: Product = { variantId, variantCode: p.code, variantName: p.name, tracking: p.tracking, uomCode: p.uomCode, lotCode, lineId, ownerName: '', qty, counted: '' }
    return page(ctx, doc, locations, { location, product, failure: formFailure(error) })
  }
}
