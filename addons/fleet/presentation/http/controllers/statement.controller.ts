/** Filo · Yakıt kartı ekstresini içe aktarma ekranı (Modül Kitapçığı fleet, kabul 4). */
import { decodeText, parseCsv, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ImportFuelStatement, type StatementImportDto } from '../../../contracts/index.ts'
import { StatementColumnLabels } from '../../../application/statement.ts'
import { formFailure, type FormFailure } from '../form-errors.ts'

function page(ctx: HttpRequestContext, extra: { result?: StatementImportDto; failure?: FormFailure; fileName?: string } = {}, status?: number): HttpResponse {
  return respond.view(
    'fleet::card-lines/import',
    {
      result: null,
      failure: null,
      fileName: '',
      ...extra,
      columns: StatementColumnLabels.join(', '),
      links: { index: ctx.url('card-lines.index'), action: ctx.url('card-lines.import-store'), template: ctx.url('card-lines.import-template') },
    },
    status
  )
}

export const importForm = async (ctx: HttpRequestContext): Promise<HttpResponse> => page(ctx)

/** Boş şablon: başlık ve bir örnek satır */
export const template = async (): Promise<HttpResponse> => ({
  kind: 'download',
  filename: 'yakit-ekstresi-sablonu.csv',
  contentType: 'text/csv; charset=utf-8',
  body: toCsv(
    StatementColumnLabels,
    [['34 ABC 123', '15.01.2026', '42,50', '1.850,75', '45200', 'Örnek İstasyon', '1234', 'F-001']]
  ),
})

export async function importStore(ctx: HttpRequestContext): Promise<HttpResponse> {
  const file = ctx.files.file
  if (!file || file.size === 0) return page(ctx, { failure: { message: 'Bir CSV dosyası seçin.', fields: { file: 'zorunlu' } } }, 422)
  if (!/\.(csv|txt)$/i.test(file.name))
    return page(ctx, { failure: { message: 'Excel dosyasını "CSV UTF-8" ya da "CSV (noktalı virgülle ayrılmış)" olarak kaydedip yükleyin.', fields: { file: 'yalnızca .csv' } }, fileName: file.name }, 422)
  try {
    const result = await ctx.commands.dispatch(ImportFuelStatement, { fileName: file.name, table: parseCsv(decodeText(file.bytes)) })
    return page(ctx, { result, fileName: file.name }, result.errors.length ? 422 : 200)
  } catch (error) {
    return page(ctx, { failure: formFailure(error), fileName: file.name }, 422)
  }
}
