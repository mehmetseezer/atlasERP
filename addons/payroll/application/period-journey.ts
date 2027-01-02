/** Ayın bordro adımları (ADR-0085): girişten pusulaya ve beyannameye. Hiçbiri saklanmaz; her okumada kaynağından bulunur. */
import { AuthorizationError, NotFoundError, __, dateText } from '@atlas/kernel'
import { ID, InputReader, localDate, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetPeriodJourney, PeriodSteps, type PeriodCheckDto, type PeriodStepDto } from '../contracts/index.ts'
import { monthEnd } from '../domain/calendar.ts'
import { tl } from '../domain/legal.ts'
import { declarationDay, premiumDay } from '../domain/monthly-work.ts'
import { deductionSources } from './deduction-payments.ts'
import type { Ctx, PayrollDeps } from './deps.ts'
import type { PeriodRow } from './period.ts'
import { reviewPeriod } from './period-review.ts'
import type { SlipRow } from './slip.ts'

/** İlk birkaç ad ve kalanın sayısı */
export const names = (all: readonly string[], limit = 4): string => [all.slice(0, limit).join(', '), all.length > limit ? __('ve {count} kişi daha', { count: all.length - limit }) : ''].filter(Boolean).join(' ')

/** hr kimlik bilgisini göstermiyorsa boş liste: eksik IBAN ancak görebilene söylenir. */
async function withoutIban(deps: PayrollDeps, slips: readonly SlipRow[]): Promise<string[]> {
  const out: string[] = []
  try {
    for (const s of slips) if (!tl(s.payable).isZero() && !(await deps.s.maskedIban(s.employee_id))) out.push(s.employee_name)
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error
    return []
  }
  return out
}

/** `check`: açık dönemin denetimi; kullanıcı bütün personeli göremiyorsa null */
export async function periodJourney(deps: PayrollDeps, ctx: Ctx, period: PeriodRow, check: PeriodCheckDto | null): Promise<PeriodStepDto[]> {
  const today = localDate(ctx.now())
  const page = `/payroll/periods/${period.id}`
  const payday = period.payment_date ?? monthEnd(period.month)
  const [open, posted] = [period.status === 'open', period.status === 'posted']
  const approved = posted || period.status === 'approved'
  const steps: PeriodStepDto[] = []
  const add = (key: string, state: PeriodStepDto['state'], title: string, detail: string, href = '', action = '') => steps.push({ key, state, title, detail, href: state === 'done' ? '' : href, action: state === 'done' ? '' : action })
  const until = (date: string): 'todo' | 'late' => (date < today ? 'late' : 'todo')
  const slips = open ? [] : await deps.t.slips.find({ period_id: period.id }, { orderBy: [['employee_no', 'asc']] })

  add('entries', open ? 'todo' : 'done', __('Ayın girişlerini tamamlayın'), open ? __('Mesai, eksik gün, prim ve kesintiler. {count} puantaj dolduruldu.', { count: check?.timesheets ?? (await deps.t.timesheets.count({ period_id: period.id })) }) : '', `${page}/entries`, __('Girişleri aç'))
  add('calculate', open ? 'todo' : 'done', __('Bordroyu hesaplayın'), open && check?.blockers.length ? __('{count} engel var: {first}', { count: check.blockers.length, first: check.blockers[0]! }) : '', page, __('Döneme git'))
  const look = open || approved ? 0 : (await reviewPeriod(deps, period)).rows.filter((r) => r.needsLook).length
  add('review', approved ? 'done' : 'todo', __('Geçen ayla karşılaştırın'), open || approved ? '' : look ? __('{count} kişinin ödemesine bakılmalı.', { count: look }) : __('Nedeni bilinmeyen fark yok.'), open ? '' : `${page}/review`, open ? '' : __('Farkları aç'))
  add('approve', approved ? 'done' : 'todo', __('Onaylayın'), period.status === 'pending_approval' ? __('Onay bekleniyor.') : '', open ? '' : page, open ? '' : __('Döneme git'))
  const missing = open || posted ? [] : await withoutIban(deps, slips)
  if (missing.length) add('iban', 'todo', __('Eksik IBAN bilgilerini girin'), names(missing), '/hr/employees', __('Personele git'))
  add('post', posted ? 'done' : until(payday), __('Kesinleştirin'), posted ? '' : __('Ödeme günü {date}', { date: dateText(payday) }), approved ? page : '', approved ? __('Döneme git') : '')
  if (!posted) return steps

  const unpaid = await deps.s.unpaidSources()
  const wages = slips.filter((s) => !tl(s.payable).isZero())
  if (unpaid) {
    const waiting = wages.filter((s) => unpaid.has(s.id)).length
    add('pay', waiting ? until(payday) : 'done', __('Ücretleri ödeyin'), waiting ? __('{count} kişinin ödemesi bekliyor. Ödeme günü {date}', { count: waiting, date: dateText(payday) }) : '', '/finance/payment-requests', __('Ödeme taleplerine git'))
    const sources = (await deductionSources(deps, period, slips)).filter((id) => unpaid.has(id)).length
    if (sources) add('deductions', until(payday), __('İcra, nafaka ve BES kesintilerini ödeyin'), __('{count} ödeme bekliyor. İcra kesintisi bekletilmeden icra dairesine yatırılır.', { count: sources }), '/finance/payment-requests', __('Ödeme taleplerine git'))
  } else add('pay', 'info', __('Ücretleri ödeyin'), __('Ödeme günü {date}', { date: dateText(payday) }), `/payroll/reports/payments?period=${period.id}`, __('Ödeme listesini aç'))
  add('slips', period.slips_sent_at ? 'done' : 'todo', __('Pusulaları dağıtın'), period.slips_sent_at ? '' : __('{count} pusula', { count: slips.length }), `${page}/delivery`, __('Dağıtımı aç'))
  const others = (await ctx.extensions.collect(PeriodSteps, { periodId: period.id, month: period.month })).flat()
  if (others.length) steps.push(...others)
  else if (declarationDay(period.month) >= today) add('declaration', 'info', __('Muhtasar ve prim hizmet beyannamesini verin'), __('Son gün {date}; hafta sonuna ya da tatile denk gelirse ilk iş günü.', { date: dateText(declarationDay(period.month)) }), `/payroll/reports?period=${period.id}&kind=muhsgk`, __('Listeleri aç'))
  if (premiumDay(period.month) >= today) add('premium', 'info', __('SGK primini ödeyin'), __('Son gün {date}; hafta sonuna ya da tatile denk gelirse ilk iş günü.', { date: dateText(premiumDay(period.month)) }), `/payroll/reports?period=${period.id}&kind=aphb`, __('Prim listesini aç'))
  return steps
}

export const periodJourneyHandler = (deps: PayrollDeps): QueryHandlerRegistration<{ periodId: string }, readonly PeriodStepDto[]> => ({
  query: GetPeriodJourney,
  access: { permission: 'payroll.period.read' },
  validate(input) {
    const r = new InputReader(input)
    const periodId = r.text('periodId', { required: true, pattern: ID }) ?? ''
    r.done()
    return { periodId }
  },
  async handle({ periodId }, ctx) {
    const period = await deps.t.periods.findOne({ id: periodId })
    if (!period) throw new NotFoundError(__('Bordro dönemi bulunamadı.'))
    // Dönem sayfası denetimi ayrıca gösterir; burada yalnızca adımın durumu yeter.
    return periodJourney(deps, ctx, period, null)
  },
})
