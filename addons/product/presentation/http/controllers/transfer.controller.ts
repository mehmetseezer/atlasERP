/**
 * Ürün içe ve dışa aktarma ekranları (Modül Kitapçığı product, "Ekranlar").
 */
import { __ } from '@atlas/kernel'
import { localDate, decodeText, parseCsv, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ExportProducts, ImportProducts, type ProductImportResultDto } from '../../../contracts/index.ts'
import { flag, formFailure, type FormFailure } from '../form-errors.ts'

export async function exportCsv(ctx: HttpRequestContext): Promise<HttpResponse> {
  const data = await ctx.queries.ask(ExportProducts, ctx.query.inactive === '1' ? { includeInactive: true } : {})
  const csv = toCsv(
    data.columns.map((c) => c.label),
    data.rows.map((r) => data.columns.map((c) => r[c.key] ?? ''))
  )
  const today = localDate(new Date())
  return { kind: 'download', filename: `urunler-${today}.csv`, contentType: 'text/csv; charset=utf-8', body: csv }
}

function page(
  ctx: HttpRequestContext,
  extra: { result?: ProductImportResultDto; failure?: FormFailure; fileName?: string; dryRun?: boolean } = {},
  status?: number
): HttpResponse {
  return respond.view(
    'product::products/import',
    {
      ...extra,
      dryRun: extra.dryRun ?? true,
      links: {
        index: ctx.url('products.index'),
        action: ctx.url('products.import.store'),
        template: ctx.url('products.import.template'),
      },
    },
    status
  )
}

export const importForm = async (ctx: HttpRequestContext): Promise<HttpResponse> => page(ctx)

/** Boş şablon: yalnızca başlık satırı ve bir örnek. */
export async function template(ctx: HttpRequestContext): Promise<HttpResponse> {
  const data = await ctx.queries.ask(ExportProducts, {})
  const sample: Record<string, string> = {
    name: __('Örnek ürün'),
    type: 'Stoklu',
    uom: 'C62',
    sold: __('Evet'),
    purchased: __('Evet'),
    manufactured: __('Hayır'),
    tracking: __('Yok'),
    active: __('Evet'),
  }
  const csv = toCsv(
    data.columns.map((c) => c.label),
    [data.columns.map((c) => sample[c.key] ?? '')]
  )
  return { kind: 'download', filename: 'urun-sablonu.csv', contentType: 'text/csv; charset=utf-8', body: csv }
}

export async function importStore(ctx: HttpRequestContext): Promise<HttpResponse> {
  const file = ctx.files.file
  const dryRun = flag(ctx.body.dryRun)
  if (!file || file.size === 0)
    return page(ctx, { failure: { message: __('Bir CSV dosyası seçin.'), fields: { file: 'zorunlu' } }, dryRun }, 422)
  if (!/\.(csv|txt)$/i.test(file.name))
    return page(
      ctx,
      {
        failure: {
          message:
            __('Excel dosyasını "CSV UTF-8 (virgülle ayrılmış)" ya da "CSV (noktalı virgülle ayrılmış)" olarak kaydedip yükleyin.'),
          fields: { file: __('yalnızca .csv') },
        },
        fileName: file.name,
        dryRun,
      },
      422
    )
  const table = parseCsv(decodeText(file.bytes))
  const [header = [], ...body] = table
  const rows = body.map((cells) => Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ''])))
  try {
    const result = await ctx.commands.dispatch(ImportProducts, { rows, ...(dryRun ? { dryRun } : {}) })
    return page(ctx, { result, fileName: file.name, dryRun }, result.errors.length ? 422 : 200)
  } catch (error) {
    return page(ctx, { failure: formFailure(error), fileName: file.name, dryRun }, 422)
  }
}
