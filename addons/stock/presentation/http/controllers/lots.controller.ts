/** Stok yönetimi · Stok · Lot ve seriler: liste ve lot kaydı (eldeki miktar, hareketler, ek bilgiler). */
import { __ } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetLot, ListLotsOverview, SaveLotCustomFields } from '../../../contracts/index.ts'
import { formFailure, list, type FormFailure } from '../form-errors.ts'
import { ownerNames } from '../owners.ts'

const trDate = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '')

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const search = typeof ctx.query.search === 'string' ? ctx.query.search.trim().slice(0, 100) : ''
  const all = ctx.query.all === '1'
  const rows = await ctx.queries.ask(ListLotsOverview, { ...(search ? { search } : {}), inStock: !all })
  const href = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ ...(search ? { search } : {}), ...extra })
    return `${ctx.url('lots.index')}${p.size ? `?${p}` : ''}`
  }
  return respond.view('stock::stock/lots', {
    search,
    ...gridPage(
      ctx.query,
      rows.map((r) => ({ ...r, expiry: trDate(r.expiryDate), href: ctx.url('lots.show', { id: r.id }) })),
      // Lotun kendi araması tedarikçi lotuna da bakar; ikinci bir süzgeç gösterilmez.
      []
    ),
    filters: [
      { text: __('Eldekiler'), href: href({}), variant: all ? undefined : 'primary' },
      { text: __('Tümü'), href: href({ all: '1' }), variant: all ? 'primary' : undefined },
    ],
    links: { self: ctx.url('lots.index') },
  })
}

async function page(ctx: HttpRequestContext, extra: { failure?: FormFailure; saved?: string; values?: Record<string, unknown> } = {}) {
  const [lot, canEdit] = await Promise.all([ctx.queries.ask(GetLot, { id: ctx.params.id! }), ctx.can('stock.warehouse.manage')])
  const nameOf = await ownerNames(ctx, lot.quants)
  const errors: Record<string, string> = {}
  for (const [path, message] of Object.entries(extra.failure?.fields ?? {})) if (path.startsWith('custom.')) errors[path.slice(7)] = message
  return respond.view(
    'stock::stock/lot',
    {
      ...extra,
      lot,
      canEdit,
      facts: [
        { label: __('Ürün'), value: `${lot.variantCode} · ${lot.variantName}` },
        { label: __('Takip'), value: lot.isSerial ? __('Seri numarası') : __('Lot') },
        { label: __('Son kullanma tarihi'), value: trDate(lot.expiryDate) || '–' },
        { label: __('Üretim tarihi'), value: trDate(lot.productionDate) || '–' },
        { label: __('Tedarikçi lotu'), value: lot.supplierLot || '–' },
        { label: __('Eldeki'), value: `${lot.qty} ${lot.uomCode}` },
      ],
      quants: lot.quants.map((r) => ({ ...r, ownerName: nameOf(r.ownerId) })),
      moves: lot.moves.map((m) => ({ ...m, day: trDate(m.date), href: m.transferId ? ctx.url('transfers.show', { id: m.transferId }) : null })),
      custom: { definitions: lot.custom.definitions, values: extra.values ?? lot.custom.values, errors },
      links: { action: ctx.url('lots.update', { id: lot.id }), list: ctx.url('lots.index') },
    },
    extra.failure ? 422 : 200
  )
}

export const show = (ctx: HttpRequestContext): Promise<HttpResponse> => page(ctx, ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const lot = await ctx.queries.ask(GetLot, { id: ctx.params.id! })
  const body = ctx.body.custom && typeof ctx.body.custom === 'object' ? (ctx.body.custom as Record<string, unknown>) : {}
  const custom: Record<string, unknown> = {}
  for (const d of lot.custom.definitions) {
    const raw = body[d.code]
    custom[d.code] = d.type === 'multiselect' ? list(raw) : Array.isArray(raw) ? raw[raw.length - 1] : (raw ?? null)
  }
  try {
    await ctx.commands.dispatch(SaveLotCustomFields, { id: lot.id, custom })
    return respond.redirect(`${ctx.url('lots.show', { id: lot.id })}?saved=1`)
  } catch (error) {
    return page(ctx, { failure: formFailure(error), values: custom })
  }
}
