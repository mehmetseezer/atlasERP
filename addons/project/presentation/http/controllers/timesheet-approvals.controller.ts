/** Proje · Zaman onayı: yönetici bekleyen kayıtları birlikte onaylar ya da nedeniyle reddeder. */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ApproveTimesheets, ListPendingTimesheets, RejectTimesheets } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { dmy, hourText, personNames, picked, projectNames, taskNames } from '../time-view.ts'

async function page(ctx: HttpRequestContext, failure: FormFailure | null, status = 200): Promise<HttpResponse> {
  const rows = await ctx.queries.ask(ListPendingTimesheets, {})
  const [project, task, person, canReject] = await Promise.all([projectNames(ctx), taskNames(ctx), personNames(ctx), ctx.can('project.timesheet.reject')])
  const chosen = new Set(picked(ctx))
  const done = /^\d+$/.test(str(ctx.query.count)) ? Number(ctx.query.count) : 0
  return respond.view(
    'project::timesheets/approvals',
    {
      rows: rows.map((r) => ({
        id: r.id,
        href: ctx.url('timesheets.show', { id: r.id }),
        checked: chosen.has(r.id),
        cells: [dmy(r.workDate), person(r.userId), project(r.projectId), task(r.taskId), r.description, hourText(r.hours), r.billable ? __('Evet') : __('Hayır')],
      })),
      canReject,
      rejectReason: str(ctx.body.rejectReason),
      failure,
      saved: done ? __('{done} kayıt {saved}.', { done, saved: ctx.query.saved === 'reject' ? __('reddedildi') : __('onaylandı') }) : null,
      links: { index: ctx.url('timesheets.index'), approve: ctx.url('timesheets.approve-selected'), reject: ctx.url('timesheets.reject-selected') },
    },
    status
  )
}

export const index = (ctx: HttpRequestContext) => page(ctx, null)

export function decide(id: 'approve' | 'reject') {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const ids = picked(ctx)
    try {
      const { count } =
        id === 'approve' ? await ctx.commands.dispatch(ApproveTimesheets, { ids }) : await ctx.commands.dispatch(RejectTimesheets, { ids, rejectReason: str(ctx.body.rejectReason) })
      return respond.redirect(`${ctx.url('timesheets.approvals')}?saved=${id}&count=${count}`)
    } catch (error) {
      const failure = formFailure(error)
      return page(ctx, failure.fields.ids ? { ...failure, message: __('En az bir kayıt seçin.') } : failure, 422)
    }
  }
}
