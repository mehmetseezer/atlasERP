/** Başka modüllerin seçim listeleri. Modül kurulu değilse ya da kullanıcı göremiyorsa alan ekranda görünmez. */
import { __ } from '@atlas/kernel'
import type { HttpRequestContext } from '@atlas/sdk'
import { ListOutsideChoices, type OutsideSource } from '../../contracts/index.ts'

export interface Option {
  readonly value: string
  readonly label: string
}

const load = async (ctx: HttpRequestContext, source: OutsideSource) => ((await ctx.can('fleet.vehicle.read')) ? await ctx.queries.ask(ListOutsideChoices, { source }) : { installed: false, options: [] })

/** Listelenecek kayıt yoksa null. Kayıtlı değer listede yoksa kaybolmasın diye eklenir. */
export async function outsideOptions(ctx: HttpRequestContext, source: OutsideSource, current?: string): Promise<Option[] | null> {
  const { options } = await load(ctx, source)
  if (!options.length) return null
  return !current || options.some((o) => o.value === current) ? [...options] : [...options, { value: current, label: __('Listede olmayan kayıt') }]
}

/** Liste ve CSV'de kimliği ada çevirmek için; modül yoksa boş. */
export const outsideLabels = async (ctx: HttpRequestContext, source: OutsideSource): Promise<readonly Option[]> => (await load(ctx, source)).options
