/** Proje · Haftalık zaman çizelgesi: kişi haftasını tek tabloda girer ve onaya gönderir. */
import { __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetTimesheetWeek, SaveTimesheetWeek, type WeekCellDto } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { dmy, hourText } from '../time-view.ts'

const DAYS = translated(['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'])
/** Yeni iş için açık duran boş satır */
const BLANK_ROWS = 3
const MAX_ROWS = 100
const ISO = /^\d{4}-\d{2}-\d{2}$/
const EMPTY: WeekCellDto = { draft: '', locked: '', several: false }

const shift = (day: string, by: number) => new Date(Date.parse(day) + by * 86_400_000).toISOString().slice(0, 10)

/** Formdaki satırlar: iş_<n> ve s_<n>_<gün> */
function rowsOf(ctx: HttpRequestContext) {
  const count = Math.min(Number(ctx.body.count) || 0, MAX_ROWS)
  return Array.from({ length: count }, (_, i) => ({ work: str(ctx.body[`work_${i}`]), hours: DAYS.map((_d, day) => str(ctx.body[`h_${i}_${day}`])) }))
}

async function page(ctx: HttpRequestContext, date: string, failure: FormFailure | null, status = 200): Promise<HttpResponse> {
  const [week, canSubmit] = await Promise.all([ctx.queries.ask(GetTimesheetWeek, date ? { date } : {}), ctx.can('project.timesheet.submit')])
  const typed = failure ? rowsOf(ctx) : []
  const known = week.rows.map((r) => ({ work: r.taskId ? `${r.projectId}|${r.taskId}` : r.projectId, label: r.label, cells: r.cells, total: hourText(r.total) }))
  const added = typed.slice(known.length)
  const blank = Array.from({ length: Math.max(BLANK_ROWS, added.length) }, (_, i) => ({ work: added[i]?.work ?? '', label: '', cells: DAYS.map(() => EMPTY), total: '' }))
  const link = (from: string) => `${ctx.url('timesheets.week')}?date=${from}`
  return respond.view(
    'project::timesheets/week',
    {
      from: week.from,
      range: `${dmy(week.from)} - ${dmy(week.days[6]!)}`,
      days: week.days.map((d, i) => ({ label: `${DAYS[i]} ${d.slice(8)}.${d.slice(5, 7)}`, total: hourText(week.dayTotals[i]!) })),
      total: hourText(week.total),
      rows: [...known, ...blank].map((r, i) => ({
        ...r,
        cells: r.cells.map((c, day) => ({ name: `h_${i}_${day}`, value: typed[i]?.hours[day] ?? hourText(c.draft), locked: hourText(c.locked), several: c.several, day: DAYS[day], error: failure?.fields[`rows.${i}.hours.${day}`] })),
        error: failure?.fields[`rows.${i}.projectId`],
      })),
      choices: week.choices,
      drafts: week.drafts,
      rejected: week.rejected.map((r) => ({ day: dmy(r.workDate), reason: r.reason, href: ctx.url('timesheets.show', { id: r.id }) })),
      canSubmit,
      failure,
      saved: ctx.query.saved === 'submitted' ? __('Haftanız kaydedildi ve onaya gönderildi.') : ctx.query.saved ? __('Haftanız kaydedildi.') : null,
      links: { save: ctx.url('timesheets.week-save'), previous: link(shift(week.from, -7)), next: link(shift(week.from, 7)), today: ctx.url('timesheets.week'), index: ctx.url('timesheets.index') },
    },
    status
  )
}

const dateOf = (v: unknown) => (ISO.test(str(v)) && !Number.isNaN(Date.parse(str(v))) ? str(v) : '')

export const show = (ctx: HttpRequestContext) => page(ctx, dateOf(ctx.query.date), null)

export async function save(ctx: HttpRequestContext): Promise<HttpResponse> {
  const from = dateOf(ctx.body.from)
  const submit = ctx.body.submit === '1'
  const typed = rowsOf(ctx)
  // Boş satırlar gönderilmez; hata yolu ekrandaki satıra geri çevrilir.
  const sent = typed.map((r, i) => ({ ...r, i })).filter((r) => r.work || r.hours.some((h) => h.trim()))
  try {
    await ctx.commands.dispatch(SaveTimesheetWeek, {
      from,
      rows: sent.map((r) => {
        const [projectId = '', taskId] = r.work.split('|')
        return { projectId, ...(taskId ? { taskId } : {}), hours: r.hours }
      }),
      submit,
    })
    return respond.redirect(`${ctx.url('timesheets.week')}?date=${from}&saved=${submit ? 'submitted' : '1'}`)
  } catch (error) {
    const failure = formFailure(error)
    const fields = Object.fromEntries(Object.entries(failure.fields).map(([path, message]) => [path.replace(/^rows\.(\d+)/, (_m, n: string) => `rows.${sent[Number(n)]?.i ?? n}`), message]))
    return page(ctx, from, { ...failure, fields }, 422)
  }
}
