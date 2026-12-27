/** Bordro · Fark bordroları: liste, personel ücretleri, ay ay fark ve onay. */
import { __, translated, decimalText } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ApproveRetroRun, CreateRetroRun, DeleteRetroRun, GetRetroRun, PageRetroRuns, RemoveRetroPerson, ReopenRetroRun, UpdateRetroRun, type RetroRunDetailDto, type RetroRunDto } from '../../../contracts/index.ts'
import { formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'

const FIELDS = translated([
  { value: 'number', label: 'Numara' },
  { value: 'reason', label: 'Açıklama' },
  { value: 'fromMonth', label: 'İlk ay' },
])
const badge = (d: RetroRunDto) =>
  d.status === 'draft' ? { text: __('Taslak'), variant: 'info' } : d.periodStatus === 'posted' ? { text: __('Bordroya geçti'), variant: 'success' } : { text: __('{periodMonth} bordrosunda', { periodMonth: d.periodMonth }), variant: 'warning' }
const SAVED: Record<string, string> = translated({
  created: 'Fark hesaplandı. Yeni ücretleri denetleyin.',
  updated: 'Ücretler kaydedildi, fark yeniden hesaplandı.',
  removed: 'Personel listeden çıkarıldı.',
  approve: 'Fark onaylandı; dönemin bordrosu hesaplanınca ödenir.',
  reopen: 'Onay geri alındı; fark dönemden çıkarıldı.',
})
type Values = Record<string, string>
interface Attempt {
  readonly failure?: FormFailure
  readonly values?: Values
  readonly wages?: Readonly<Record<string, string>>
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageRetroRuns, { grid })
  return respond.view('payroll::retro-runs/index', {
    ...pageGrid(grid, page, FIELDS, (d) => ({ href: ctx.url('retro-runs.show', { id: d.id }), number: d.number, cells: [d.reason, d.fromMonth, d.toMonth, d.periodMonth], total: trMoney(d.grossTotal), badge: badge(d) })),
    canManage: await ctx.can('payroll.retro-run.manage'),
    links: { create: ctx.url('retro-runs.new') },
  })
}

async function form(ctx: HttpRequestContext, doc: RetroRunDetailDto | undefined, attempt: Attempt = {}): Promise<HttpResponse> {
  const [canManage, canApprove] = await Promise.all([ctx.can('payroll.retro-run.manage'), ctx.can('payroll.retro-run.approve')])
  const at = (name: string, params: Record<string, string> = {}) => (doc ? ctx.url(`retro-runs.${name}`, { id: doc.id, ...params }) : '')
  const saved = SAVED[str(ctx.query.saved)]
  return respond.view(
    'payroll::retro-runs/form',
    {
      doc: doc ?? null,
      editable: canManage && doc?.status !== 'approved',
      canApprove: canApprove && doc?.status === 'draft' && doc.people.length > 0,
      canReopen: canApprove && doc?.status === 'approved' && doc.periodStatus === 'open',
      badge: doc ? badge(doc) : null,
      meta: doc ? [{ icon: 'ti ti-calendar', text: `${doc.fromMonth} – ${doc.toMonth}` }, { icon: 'ti ti-coins', text: __('Brüt fark {grossTotal} TL', { grossTotal: trMoney(doc.grossTotal) }) }] : [],
      values: attempt.values ?? { fromMonth: doc?.fromMonth ?? '', percent: '', reason: doc?.reason ?? '' },
      people: (doc?.people ?? []).map((p) => ({
        id: p.employeeId,
        no: p.employeeNo,
        name: p.employeeName,
        oldWage: trMoney(p.oldWage),
        newWage: attempt.wages?.[p.employeeId] ?? decimalText(p.newWage),
        newWageText: trMoney(p.newWage),
        gross: trMoney(p.gross),
        remove: at('remove-person', { employeeId: p.employeeId }),
      })),
      lines: (doc?.people ?? []).flatMap((p) =>
        p.lines.map((l) => ({
          texts: [p.employeeName, l.month],
          amounts: [l.paid, l.settled, l.gross, l.sgkBase, l.sgkEmployee, l.unemploymentEmployee, l.sgkEmployer, l.unemploymentEmployer].map(trMoney),
        }))
      ),
      ...(attempt.failure ? { failure: attempt.failure } : saved ? { saved } : {}),
      links: {
        index: ctx.url('retro-runs.index'),
        action: doc ? at('update') : ctx.url('retro-runs.store'),
        approve: at('approve'),
        reopen: at('reopen'),
        remove: at('destroy'),
        report: doc?.periodId ? `${ctx.url('reports.index')}?kind=fark&period=${doc.periodId}` : '',
      },
    },
    attempt.failure ? 422 : 200
  )
}

const load = (ctx: HttpRequestContext) => ctx.queries.ask(GetRetroRun, { id: ctx.params.id! })
const back = (ctx: HttpRequestContext, id: string, saved: string) => respond.redirect(`${ctx.url('retro-runs.show', { id })}?saved=${saved}`)

export const create = (ctx: HttpRequestContext) => form(ctx, undefined)
export const show = async (ctx: HttpRequestContext) => form(ctx, await load(ctx))

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [fromMonth, percent, reason] = [str(ctx.body.fromMonth).trim(), str(ctx.body.percent).trim(), str(ctx.body.reason).trim()]
  try {
    return back(ctx, (await ctx.commands.dispatch(CreateRetroRun, { fromMonth, percent, reason })).id, 'created')
  } catch (error) {
    return form(ctx, undefined, { values: { fromMonth, percent, reason }, failure: formFailure(error) })
  }
}

/** Komutu çalıştırır; hata olursa kaydı girilenlerle yeniden gösterir. */
async function step(ctx: HttpRequestContext, saved: string, run: (doc: RetroRunDetailDto, version: number) => Promise<unknown>, attempt: (doc: RetroRunDetailDto) => Attempt = () => ({})): Promise<HttpResponse> {
  const doc = await load(ctx)
  try {
    await run(doc, Number(ctx.body.version) || doc.version)
    return back(ctx, doc.id, saved)
  } catch (error) {
    return form(ctx, doc, { ...attempt(doc), failure: formFailure(error) })
  }
}
export function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const reason = str(ctx.body.reason).trim()
  const wages = Object.fromEntries(Object.keys(ctx.body).flatMap((k) => (k.startsWith('wage_') ? [[k.slice(5), str(ctx.body[k]).trim()]] : [])))
  return step(
    ctx,
    'updated',
    ({ id }, version) => ctx.commands.dispatch(UpdateRetroRun, { id, version, reason, wages: Object.entries(wages).map(([employeeId, newWage]) => ({ employeeId, newWage })) }),
    (doc) => ({ values: { fromMonth: doc.fromMonth, percent: '', reason }, wages })
  )
}
export const removePerson = (ctx: HttpRequestContext) => step(ctx, 'removed', ({ id }) => ctx.commands.dispatch(RemoveRetroPerson, { id, employeeId: ctx.params.employeeId! }))
export const act = (action: 'approve' | 'reopen') => (ctx: HttpRequestContext) => step(ctx, action, ({ id }, version) => ctx.commands.dispatch(action === 'approve' ? ApproveRetroRun : ReopenRetroRun, { id, version }))

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteRetroRun, { id: ctx.params.id! })
    return respond.redirect(ctx.url('retro-runs.index'))
  } catch (error) {
    return form(ctx, await load(ctx), { failure: formFailure(error) })
  }
}
