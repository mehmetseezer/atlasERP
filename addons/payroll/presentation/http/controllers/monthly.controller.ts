/** Bordro · Ayın işi (ADR-0085): toplu girişler, Excel'den aktarma, geçen ayla karşılaştırma, pusula dağıtımı. */
import { __, amountText, dateText, dateTimeText, decimalText } from '@atlas/kernel'
import { decodeText, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetPeriodEntries,
  GetPeriodReview,
  GetSlipDelivery,
  ImportEntries,
  PreviewEntryImport,
  SavePeriodEntries,
  SendSlips,
  TimesheetMissingDayCodeOptions,
  type EntryImportPreviewDto,
  type PeriodEntryInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'

const periodUrl = (ctx: HttpRequestContext) => ctx.url('periods.show', { id: ctx.params.id! })
const months = (month: string) => dateText(month)

// --- Ayın girişleri -----------------------------------------------------------------------------

const FIELDS = ['unpaidLeaveDays', 'sickDays', 'missingDayCode', 'overtimeHours', 'excessHours', 'holidayWorkDays', 'note'] as const

async function entriesPage(ctx: HttpRequestContext, extra: { failure?: FormFailure; saved?: string } = {}): Promise<HttpResponse> {
  const id = ctx.params.id!
  const [data, canEdit, canImport] = await Promise.all([ctx.queries.ask(GetPeriodEntries, { periodId: id }), ctx.can('payroll.timesheet.update'), ctx.can('payroll.adjustment.create')])
  const number = (v: string | number) => (v && Number(v) ? decimalText(String(v)) : '')
  return respond.view(
    'payroll::periods/entries',
    {
      month: months(data.month),
      editable: data.isOpen && canEdit,
      failure: extra.failure ?? null,
      saved: extra.saved ?? '',
      codes: [{ value: '', label: '' }, ...TimesheetMissingDayCodeOptions.map((o) => ({ value: o.value, label: `${o.value} ${o.label}` }))],
      rows: data.rows.map((r) => {
        const kept: Record<(typeof FIELDS)[number], string> = { unpaidLeaveDays: number(r.unpaidLeaveDays), sickDays: number(r.sickDays), missingDayCode: r.missingDayCode, overtimeHours: number(r.overtimeHours), excessHours: number(r.excessHours), holidayWorkDays: number(r.holidayWorkDays), note: r.note }
        // Reddedilen formda yazılanlar kaybolmaz.
        const values = extra.failure ? Object.fromEntries(FIELDS.map((f) => [f, str(ctx.body[`${f}_${r.timesheetId}`])])) : kept
        return { ...r, values, items: r.items.map((i) => ({ text: `${i.name} ${i.kind === 'deduction' ? '−' : ''}${amountText(i.amount)}`, isRecurring: i.isRecurring })) }
      }),
      links: {
        action: ctx.url('periods.save-entries', { id }),
        period: periodUrl(ctx),
        importing: data.isOpen && canImport ? ctx.url('periods.import-entries', { id }) : '',
        adjustment: data.isOpen && canImport ? ctx.url('adjustments.new') : '',
      },
    },
    extra.failure ? 422 : 200
  )
}
export function entries(ctx: HttpRequestContext): Promise<HttpResponse> {
  const count = ctx.query.saved === undefined ? undefined : Number(ctx.query.saved) || 0
  return entriesPage(ctx, count === undefined ? {} : { saved: count ? __('{count} kişinin girişi kaydedildi.', { count }) : __('Değişen giriş yok.') })
}
export async function saveEntries(ctx: HttpRequestContext): Promise<HttpResponse> {
  const ids = Object.keys(ctx.body).flatMap((key) => (key.startsWith('version_') ? [key.slice('version_'.length)] : []))
  const rows = ids.map((id) => {
    const cell = (name: string) => str(ctx.body[`${name}_${id}`]).trim()
    return { timesheetId: id, version: Number(cell('version')), unpaidLeaveDays: cell('unpaidLeaveDays') || 0, sickDays: cell('sickDays') || 0, missingDayCode: cell('missingDayCode'), overtimeHours: cell('overtimeHours'), excessHours: cell('excessHours'), holidayWorkDays: cell('holidayWorkDays'), note: cell('note') }
  })
  try {
    // Sayıların biçimi komutta denetlenir.
    const { changed } = await ctx.commands.dispatch(SavePeriodEntries, { periodId: ctx.params.id!, rows: rows as unknown as PeriodEntryInput[] })
    return respond.redirect(`${ctx.url('periods.entries', { id: ctx.params.id! })}?saved=${changed}`)
  } catch (error) {
    const failure = formFailure(error)
    // Kuralın reddettiği satırın kimliği iletinin içindedir.
    return entriesPage(ctx, { failure: { ...failure, message: (error as Error).message === __('Geçersiz girdi') ? failure.message : (error as Error).message } })
  }
}

// --- Excel'den aktarma --------------------------------------------------------------------------

function importPage(ctx: HttpRequestContext, content: string, extra: { failure?: FormFailure; preview?: EntryImportPreviewDto; imported?: number } = {}): HttpResponse {
  const p = extra.preview
  const id = ctx.params.id!
  return respond.view(
    'payroll::periods/import',
    {
      content,
      failure: extra.failure ?? null,
      saved: extra.imported ? __('{count} kişinin girişi aktarıldı.', { count: extra.imported }) : '',
      ready: !!p && !p.problem && !p.problemCount && p.changeCount > 0,
      preview: p ? { ...p, rows: [...p.rows].sort((a, b) => Number(!a.problem) - Number(!b.problem)) } : null,
      links: { action: ctx.url('periods.run-import', { id }), entries: ctx.url('periods.entries', { id }) },
    },
    extra.failure ? 422 : 200
  )
}
/** Yüklenen CSV'nin metni; dosya yoksa yapıştırılan metin. Excel dosyası okunmaz. */
export function pastedContent(ctx: HttpRequestContext): { readonly content: string; readonly failure?: FormFailure } {
  const file = ctx.files.file
  const content = str(ctx.body.content)
  if (!file?.size) return { content }
  if (/\.(xlsx?|pdf)$/i.test(file.name)) return { content, failure: { message: __('Excel dosyasını CSV olarak kaydedip yükleyin ya da hücreleri kopyalayıp yapıştırın.'), fields: { file: __('desteklenmeyen dosya') } } }
  return { content: decodeText(file.bytes) }
}
export async function importForm(ctx: HttpRequestContext): Promise<HttpResponse> {
  return importPage(ctx, '', { imported: Number(ctx.query.imported) || 0 })
}
export async function runImport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { content, failure } = pastedContent(ctx)
  if (failure) return importPage(ctx, content, { failure })
  const input = { periodId: ctx.params.id!, content }
  try {
    if (str(ctx.body.intent) === 'import') {
      const { people } = await ctx.commands.dispatch(ImportEntries, input)
      return respond.redirect(`${ctx.url('periods.import-entries', { id: input.periodId })}?imported=${people}`)
    }
    return importPage(ctx, content, { preview: await ctx.queries.ask(PreviewEntryImport, input) })
  } catch (error) {
    return importPage(ctx, content, { failure: formFailure(error) })
  }
}

// --- Geçen ayla karşılaştırma -------------------------------------------------------------------

export async function review(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetPeriodReview, { periodId: ctx.params.id! })
  const label = { people: __('Personel'), gross: __('Brüt toplam'), payable: __('Ödenecek'), cost: __('İşveren maliyeti') }
  const money = (v: string | null) => (v === null ? '' : trMoney(v))
  const sign = (v: string) => (v.startsWith('-') || !Number(v) ? '' : '+')
  return respond.view('payroll::periods/review', {
    month: months(r.month),
    previous: r.previousMonth && months(r.previousMonth),
    totals: r.totals.map((t) => ({ label: label[t.key], previous: t.key === 'people' ? t.previous : trMoney(t.previous), current: t.key === 'people' ? t.current : trMoney(t.current) })),
    look: r.rows.filter((x) => x.needsLook).length,
    rows: r.rows.map((x) => ({
      number: x.employeeNo,
      name: x.employeeName,
      href: x.slipId ? ctx.url('slips.print', { id: x.slipId }) : '',
      previous: money(x.previousPayable),
      current: money(x.payable),
      difference: `${sign(x.difference)}${trMoney(x.difference)}`,
      reasons: x.reasons,
      needsLook: x.needsLook,
    })),
    links: { period: periodUrl(ctx) },
  })
}

// --- Pusula dağıtımı ----------------------------------------------------------------------------

async function deliveryPage(ctx: HttpRequestContext, extra: { failure?: FormFailure; saved?: string } = {}): Promise<HttpResponse> {
  const id = ctx.params.id!
  const d = await ctx.queries.ask(GetSlipDelivery, { periodId: id })
  const channel = { account: __('Sistemde görür'), email: __('E-posta'), print: __('Elden') }
  const state = (r: (typeof d.rows)[number]) =>
    r.viewedAt ? __('{when} açtı', { when: dateTimeText(r.viewedAt) }) : r.emailedTo ? __('{address} adresine gönderildi', { address: r.emailedTo }) : !d.sentAt ? '' : r.channel === 'account' ? __('Bildirildi, henüz açmadı') : r.channel === 'email' ? __('Gönderilmedi') : __('Yazdırıp verin')
  const waiting = d.rows.filter((r) => r.channel === 'email' && !r.emailedTo).length
  return respond.view(
    'payroll::periods/delivery',
    {
      month: months(d.month),
      failure: extra.failure ?? null,
      saved: extra.saved ?? '',
      isPosted: d.isPosted,
      sentAt: d.sentAt && dateTimeText(d.sentAt),
      version: d.version,
      waiting,
      canEmail: d.canEmail,
      sendable: d.isPosted && (!d.sentAt || waiting > 0),
      rows: d.rows.map((r) => ({ number: r.employeeNo, name: r.employeeName, href: ctx.url('slips.print', { id: r.slipId }), channel: channel[r.channel], email: r.channel === 'email' ? r.email : '', state: state(r) })),
      links: { action: ctx.url('periods.send-slips', { id }), period: periodUrl(ctx), print: ctx.url('slips.print-all', { id }) },
    },
    extra.failure ? 422 : 200
  )
}
export function delivery(ctx: HttpRequestContext): Promise<HttpResponse> {
  if (ctx.query.notified === undefined) return deliveryPage(ctx)
  const n = (key: string) => Number(ctx.query[key]) || 0
  return deliveryPage(ctx, { saved: __('{notified} kişiye bildirim, {emailed} kişiye e-posta gönderildi. Elden verilecek {printed} pusula var.', { notified: n('notified'), emailed: n('emailed'), printed: n('printed') }) })
}
export async function sendSlips(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    const r = await ctx.commands.dispatch(SendSlips, { periodId: id, version: Number(ctx.body.version), email: flag(ctx.body.email) })
    return respond.redirect(`${ctx.url('periods.delivery', { id })}?notified=${r.notified}&emailed=${r.emailed}&printed=${r.printed}`)
  } catch (error) {
    return deliveryPage(ctx, { failure: formFailure(error) })
  }
}
