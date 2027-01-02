/** İnsan kaynakları · Toplu işlemler: Excel'den personel aktarma ve toplu izin (ADR-0083). */
import { __, dateText, decimalText } from '@atlas/kernel'
import { decodeText, localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { CreateBulkLeave, ImportPeople, PreviewBulkLeave, PreviewPeopleImport, type PeopleImportPreviewDto } from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { departmentOptions, leaveTypeOptions } from './options.ts'

const date = (iso: string) => (iso ? dateText(iso) : '')

// --- Personel aktarma ---------------------------------------------------------------------------

interface ImportValues {
  content: string
  balanceDate: string
  createMissing: boolean
}
function peoplePage(ctx: HttpRequestContext, values: ImportValues, extra: { failure?: FormFailure; preview?: PeopleImportPreviewDto; imported?: number } = {}): HttpResponse {
  const p = extra.preview
  return respond.view(
    'hr::bulk/people',
    {
      values,
      failure: extra.failure ?? null,
      saved: extra.imported ? __('{count} kişi aktarıldı.', { count: extra.imported }) : '',
      ready: !!p && !p.problem && !p.problemCount,
      preview: p ? { ...p, rows: [...p.rows].sort((a, b) => Number(!a.problem) - Number(!b.problem)).map((r) => ({ ...r, birthDate: date(r.birthDate), startDate: date(r.startDate), leave: r.leave && decimalText(r.leave) })) } : null,
      links: { action: ctx.url('people-import.store'), index: ctx.url('employees.index') },
    },
    extra.failure ? 422 : 200
  )
}
export async function people(ctx: HttpRequestContext): Promise<HttpResponse> {
  return peoplePage(ctx, { content: '', balanceDate: localDate(new Date()), createMissing: true }, { imported: Number(ctx.query.imported) || 0 })
}
export async function importPeople(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values: ImportValues = { content: str(ctx.body.content), balanceDate: str(ctx.body.balanceDate), createMissing: flag(ctx.body.createMissing) }
  const file = ctx.files.file
  if (file?.size) {
    if (/\.(xlsx?|pdf)$/i.test(file.name)) return peoplePage(ctx, values, { failure: { message: __('Excel dosyasını CSV olarak kaydedip yükleyin ya da hücreleri kopyalayıp yapıştırın.'), fields: { file: __('desteklenmeyen dosya') } } })
    values.content = decodeText(file.bytes)
  }
  try {
    if (str(ctx.body.intent) === 'import') {
      const { imported } = await ctx.commands.dispatch(ImportPeople, values)
      return respond.redirect(`${ctx.url('people-import.new')}?imported=${imported}`)
    }
    return peoplePage(ctx, values, { preview: await ctx.queries.ask(PreviewPeopleImport, values) })
  } catch (error) {
    return peoplePage(ctx, values, { failure: formFailure(error) })
  }
}

// --- Toplu izin ---------------------------------------------------------------------------------

interface LeaveValues {
  typeId: string
  startDate: string
  endDate: string
  halfDay: boolean
  reason: string
  departmentId: string
}
interface LeaveExtra {
  failure?: FormFailure
  rows?: Array<{ employeeId: string; number: string; name: string; department: string; days: string; problem: string; chosen: boolean }>
  result?: { created: number; skipped: readonly string[] }
}
async function leavePage(ctx: HttpRequestContext, values: LeaveValues, extra: LeaveExtra = {}): Promise<HttpResponse> {
  const [types, departments] = await Promise.all([leaveTypeOptions(ctx), departmentOptions(ctx)])
  return respond.view(
    'hr::bulk/leave',
    {
      values,
      failure: extra.failure ?? null,
      saved: extra.result ? __('{count} kişiye izin yazıldı.', { count: extra.result.created }) : '',
      skipped: extra.result?.skipped ?? [],
      rows: extra.rows ?? null,
      ready: !!extra.rows?.some((r) => !r.problem),
      options: { typeId: types, departmentId: departments },
      links: { action: ctx.url('bulk-leave.store'), index: ctx.url('leave-requests.index') },
    },
    extra.failure ? 422 : 200
  )
}
export const leave = (ctx: HttpRequestContext) => leavePage(ctx, { typeId: '', startDate: '', endDate: '', halfDay: false, reason: '', departmentId: '' })

export async function createLeave(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values: LeaveValues = { typeId: str(ctx.body.typeId), startDate: str(ctx.body.startDate), endDate: str(ctx.body.endDate), halfDay: flag(ctx.body.halfDay), reason: str(ctx.body.reason), departmentId: str(ctx.body.departmentId) }
  const { departmentId, ...input } = values
  const given = ctx.body.employeeIds
  const chosen = (Array.isArray(given) ? given : [given]).filter((x): x is string => typeof x === 'string' && !!x)
  const preview = async () => (await ctx.queries.ask(PreviewBulkLeave, { ...input, ...(departmentId ? { departmentId } : {}) })).map((r) => ({ ...r, days: r.days && decimalText(r.days), chosen: !r.problem && (!chosen.length || chosen.includes(r.employeeId)) }))
  try {
    if (str(ctx.body.intent) !== 'create') return await leavePage(ctx, values, { rows: await preview() })
    if (!chosen.length) return await leavePage(ctx, values, { rows: await preview(), failure: { message: __('En az bir personel seçin.'), fields: {} } })
    return await leavePage(ctx, values, { result: await ctx.commands.dispatch(CreateBulkLeave, { ...input, employeeIds: chosen }) })
  } catch (error) {
    return leavePage(ctx, values, { failure: formFailure(error) })
  }
}
