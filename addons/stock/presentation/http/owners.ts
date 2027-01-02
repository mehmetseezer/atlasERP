/** Ekranda malın sahibinin adı */
import { __ } from '@atlas/kernel'
import type { HttpRequestContext } from '@atlas/sdk'
import { ListGoodsOwners } from '../../contracts/index.ts'

/** Carinin adını veren işlev; adı okunamayan caride boş metin */
export async function partnerNames(ctx: HttpRequestContext, ids: ReadonlyArray<string | null>): Promise<(id: string | null) => string> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))]
  const names = new Map(wanted.length && (await ctx.can('stock.move.read')) ? (await ctx.queries.ask(ListGoodsOwners, { ids: wanted })).map((o) => [o.id, o.name]) : [])
  return (id) => (id && names.get(id)) || ''
}

/** Sahibin adını veren işlev; şirketin malında boş metin, adı görülemeyen caride "Müşteri malı" */
export async function ownerNames(ctx: HttpRequestContext, rows: ReadonlyArray<{ readonly ownerId: string | null }>): Promise<(id: string | null) => string> {
  const ids = [...new Set(rows.flatMap((r) => (r.ownerId ? [r.ownerId] : [])))]
  const names = new Map(ids.length && (await ctx.can('stock.move.read')) ? (await ctx.queries.ask(ListGoodsOwners, { ids })).map((o) => [o.id, o.name]) : [])
  return (id) => (id ? (names.get(id) ?? __('Müşteri malı')) : '')
}
