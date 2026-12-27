/** e-Belge · Kurulum · Seriler. */
import { translated } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { CreateSeries, DeleteSeries, ListSeries, SetDefaultSeries, type DocumentKindDto } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { KIND, toOptions } from '../labels.ts'

const KEYS = ['kind', 'prefix', 'year', 'nextNo'] as const
type Values = Record<(typeof KEYS)[number], string>

async function page(
  ctx: HttpRequestContext,
  extra: { saved?: string; failure?: FormFailure; values?: Values },
  status?: number
): Promise<HttpResponse> {
  const rows = await ctx.queries.ask(ListSeries, {})
  return respond.view(
    'edocument::series/index',
    {
      ...extra,
      values: extra.values ?? { kind: 'efatura', prefix: '', year: localDate(new Date()).slice(0, 4), nextNo: '1' },
      kinds: toOptions(KIND),
      rows: rows.map((s) => ({
        kind: KIND[s.kind],
        prefix: s.prefix,
        year: s.year,
        next: s.preview,
        isDefault: s.isDefault,
        canDelete: !s.isUsed,
        makeDefault: ctx.url('series.default', { id: s.id }),
        remove: ctx.url('series.destroy', { id: s.id }),
      })),
      links: { store: ctx.url('series.store') },
    },
    status
  )
}

const SAVED: Record<string, string> = translated({
  created: 'Seri eklendi.',
  default: 'Varsayılan seri değişti.',
  deleted: 'Seri silindi.',
})
export const index = (ctx: HttpRequestContext) => {
  const saved = SAVED[str(ctx.query.saved)]
  return page(ctx, saved ? { saved } : {})
}

async function run(ctx: HttpRequestContext, saved: string, work: () => Promise<unknown>, values?: Values) {
  try {
    await work()
    return respond.redirect(`${ctx.url('series.index')}?saved=${saved}`)
  } catch (error) {
    return page(ctx, { failure: formFailure(error), ...(values ? { values } : {}) }, 422)
  }
}
export function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = Object.fromEntries(KEYS.map((k) => [k, str(ctx.body[k]).trim()])) as Values
  return run(
    ctx,
    'created',
    () =>
      ctx.commands.dispatch(CreateSeries, {
        kind: values.kind as DocumentKindDto,
        prefix: values.prefix.toUpperCase(),
        ...(values.year ? { year: Number(values.year) } : {}),
        ...(values.nextNo ? { nextNo: Number(values.nextNo) } : {}),
      }),
    values
  )
}
export const makeDefault = (ctx: HttpRequestContext) =>
  run(ctx, 'default', () => ctx.commands.dispatch(SetDefaultSeries, { id: ctx.params.id! }))
export const destroy = (ctx: HttpRequestContext) =>
  run(ctx, 'deleted', () => ctx.commands.dispatch(DeleteSeries, { id: ctx.params.id! }))
