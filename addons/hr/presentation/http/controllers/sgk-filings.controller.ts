/** İnsan kaynakları · SGK bildirimleri: verilecek giriş, çıkış ve rapor bildirimleri son günüyle (ADR-0083). */
import { __, dateText, translated } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetSgkFilings, RecordSgkFiling, SgkFilingKindOptions, UndoSgkFiling, type SgkFilingDto, type SgkFilingKindDto } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const STATE: Record<SgkFilingDto['state'], { text: string; variant: string }> = translated({
  late: { text: 'Gecikti', variant: 'danger' },
  due: { text: 'Bekliyor', variant: 'warning' },
  upcoming: { text: 'Günü gelmedi', variant: 'neutral' },
  filed: { text: 'Bildirildi', variant: 'success' },
})
const view = (ctx: HttpRequestContext) => (f: SgkFilingDto) => ({
  kind: f.kind,
  sourceId: f.sourceId,
  formId: `file-${f.kind}-${f.sourceId}`,
  label: SgkFilingKindOptions.find((o) => o.value === f.kind)!.label,
  name: f.employeeName,
  number: f.employeeNumber,
  eventDate: dateText(f.eventDate),
  dueDate: dateText(f.dueDate),
  badge: STATE[f.state],
  changed: f.changed,
  open: f.state === 'late' || f.state === 'due',
  filedOn: f.filedOn ? dateText(f.filedOn) : '',
  reference: f.reference,
  source: f.sourceNo,
  href: ctx.url(f.kind === 'absence' ? 'leave-requests.show' : 'employments.show', { id: f.sourceId }),
})

async function page(ctx: HttpRequestContext, extra: { failure?: FormFailure; saved?: string } = {}): Promise<HttpResponse> {
  const d = await ctx.queries.ask(GetSgkFilings, {})
  return respond.view(
    'hr::sgk-filings/index',
    {
      started: d.started,
      canSetup: await ctx.can('hr.settings.manage'),
      today: localDate(new Date()),
      pending: d.pending.map(view(ctx)),
      filed: d.filed.map(view(ctx)),
      tiles: [
        { title: __('Geciken'), value: String(d.pending.filter((f) => f.state === 'late').length), icon: 'ti ti-alert-circle', color: 'rose' },
        { title: __('Bekleyen'), value: String(d.pending.filter((f) => f.state === 'due').length), icon: 'ti ti-clock' },
        { title: __('Günü gelmeyen'), value: String(d.pending.filter((f) => f.state === 'upcoming').length), icon: 'ti ti-calendar' },
      ],
      ...extra,
      links: { record: ctx.url('sgk-filings.record'), undo: ctx.url('sgk-filings.undo'), settings: ctx.url('settings.show') },
    },
    extra.failure ? 422 : 200
  )
}

export const index = (ctx: HttpRequestContext) => page(ctx, ctx.query.saved === '1' ? { saved: __('Bildirim kaydedildi.') } : {})

const target = (ctx: HttpRequestContext) => ({ kind: str(ctx.body.kind) as SgkFilingKindDto, sourceId: str(ctx.body.sourceId) })
const attempt = (work: (ctx: HttpRequestContext) => Promise<void>, query: string) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  try {
    await work(ctx)
    return respond.redirect(`${ctx.url('sgk-filings.index')}${query}`)
  } catch (error) {
    const failure = formFailure(error)
    return page(ctx, { failure: { ...failure, message: Object.values(failure.fields)[0] ?? failure.message } })
  }
}
export const record = attempt((ctx) => ctx.commands.dispatch(RecordSgkFiling, { ...target(ctx), filedOn: str(ctx.body.filedOn), reference: str(ctx.body.reference) }), '?saved=1')
export const undo = attempt((ctx) => ctx.commands.dispatch(UndoSgkFiling, target(ctx)), '')
