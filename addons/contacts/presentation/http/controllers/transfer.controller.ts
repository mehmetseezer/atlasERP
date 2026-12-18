/**
 * Cari içe ve dışa aktarma ekranları (Modül Kitapçığı contacts, kabul kriteri 5).
 */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportPartners,
  ImportPartners,
  type PartnerImportResultDto,
  type PartnerRoleDto,
} from '../../../contracts/index.ts'
import { decodeText, parseCsv, toCsv } from '../csv.ts'
import { flag, formFailure, type FormFailure } from '../form-errors.ts'

const ROLES = ['customer', 'supplier', 'prospect']

export async function exportCsv(ctx: HttpRequestContext): Promise<HttpResponse> {
  const role = ROLES.includes(String(ctx.query.role)) ? (String(ctx.query.role) as PartnerRoleDto) : undefined
  const data = await ctx.queries.ask(ExportPartners, {
    ...(role ? { role } : {}),
    ...(ctx.query.inactive === '1' ? { includeInactive: true } : {}),
  })
  const csv = toCsv(
    data.columns.map((c) => c.label),
    data.rows.map((r) => data.columns.map((c) => r[c.key] ?? ''))
  )
  const today = new Date().toISOString().slice(0, 10)
  return { kind: 'download', filename: `cariler-${today}.csv`, contentType: 'text/csv; charset=utf-8', body: csv }
}

function page(
  ctx: HttpRequestContext,
  extra: { result?: PartnerImportResultDto; failure?: FormFailure; fileName?: string; dryRun?: boolean } = {},
  status?: number
): HttpResponse {
  return respond.view(
    'contacts::partners/import',
    {
      ...extra,
      dryRun: extra.dryRun ?? true,
      links: {
        index: ctx.url('partners.index'),
        action: ctx.url('partners.import.store'),
        template: ctx.url('partners.import.template'),
      },
    },
    status
  )
}

export const importForm = async (ctx: HttpRequestContext): Promise<HttpResponse> => page(ctx)

/** Boş şablon: yalnızca başlık satırı ve bir örnek. */
export async function template(ctx: HttpRequestContext): Promise<HttpResponse> {
  const data = await ctx.queries.ask(ExportPartners, { role: 'prospect' })
  const sample: Record<string, string> = {
    kind: 'Tüzel kişi',
    name: 'Örnek Ticaret A.Ş.',
    roles: 'Müşteri',
    country: 'TR',
    currency: 'TRY',
    active: 'Evet',
  }
  const csv = toCsv(
    data.columns.map((c) => c.label),
    [data.columns.map((c) => sample[c.key] ?? '')]
  )
  return { kind: 'download', filename: 'cari-sablonu.csv', contentType: 'text/csv; charset=utf-8', body: csv }
}

export async function importStore(ctx: HttpRequestContext): Promise<HttpResponse> {
  const file = ctx.files.file
  const dryRun = flag(ctx.body.dryRun)
  if (!file || file.size === 0)
    return page(ctx, { failure: { message: 'Bir CSV dosyası seçin.', fields: { file: 'zorunlu' } }, dryRun }, 422)
  if (!/\.(csv|txt)$/i.test(file.name))
    return page(
      ctx,
      {
        failure: {
          message:
            'Excel dosyasını "CSV UTF-8 (virgülle ayrılmış)" ya da "CSV (noktalı virgülle ayrılmış)" olarak kaydedip yükleyin.',
          fields: { file: 'yalnızca .csv' },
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
    const result = await ctx.commands.dispatch(ImportPartners, { rows, ...(dryRun ? { dryRun } : {}) })
    return page(ctx, { result, fileName: file.name, dryRun }, result.errors.length ? 422 : 200)
  } catch (error) {
    return page(ctx, { failure: formFailure(error), fileName: file.name, dryRun }, 422)
  }
}
