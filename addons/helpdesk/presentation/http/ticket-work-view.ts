/** Kayıt sayfasındaki birleştirme, süre ve memnuniyet bölümleri. */
import { __ } from '@atlas/kernel'
import { localDate, type HttpRequestContext } from '@atlas/sdk'
import type { TicketDto, TicketWorkDto } from '../../contracts/index.ts'
import { when } from './ticket-view.ts'

const dmy = (iso: string) => iso.split('-').reverse().join('.')
const comma = (value: string) => value.replace('.', ',')
interface Option {
  readonly value: string
  readonly label: string
}

export async function workView(ctx: HttpRequestContext, record: TicketDto, work: TicketWorkDto, people: readonly Option[], draft: Readonly<Record<string, string>>) {
  const [canMerge, canLog, canSurvey] = await Promise.all([ctx.can('helpdesk.ticket.merge'), ctx.can('helpdesk.ticket.log-time'), ctx.can('helpdesk.ticket.survey')])
  const id = record.id
  const link = (t: { readonly id: string; readonly number: string; readonly subject: string }) => ({ href: ctx.url('tickets.show', { id: t.id }), text: `${t.number} · ${t.subject}` })
  const project = work.projects.find((p) => p.id === work.projectId)?.label ?? (work.projectId ? __('Listede olmayan proje') : '')
  const answered = work.score !== null
  return {
    draft,
    mergedInto: work.mergedInto ? link(work.mergedInto) : null,
    merged: work.merged.map(link),
    merge: canMerge && work.mergeTargets.length ? { action: ctx.url('tickets.merge', { id }), options: work.mergeTargets.map((t) => ({ value: t.id, label: `${t.number} · ${t.subject}` })) } : null,
    time: {
      total: comma(work.totalHours),
      project,
      projectId: work.projectId ?? '',
      projects: [{ value: '', label: __('Proje yok') }, ...work.projects.map((p) => ({ value: p.id, label: p.label })), ...(work.projectId && !work.projects.some((p) => p.id === work.projectId) ? [{ value: work.projectId, label: project }] : [])],
      projectAction: canLog && work.projectsReady ? ctx.url('tickets.project', { id }) : '',
      action: canLog && record.status !== 'cancelled' ? ctx.url('tickets.time', { id }) : '',
      today: localDate(new Date()),
      entries: work.entries.map((e) => ({
        date: dmy(e.workDate),
        person: people.find((p) => p.value === e.userId)?.label ?? (e.userId === ctx.userId ? __('Ben') : ''),
        hours: comma(e.hours),
        description: e.description,
        billable: e.billable ? __('Evet') : __('Hayır'),
        inProject: e.projectEntryId ? __('Projeye yazıldı') : __('Yalnızca bilette'),
        remove: canLog && e.userId === ctx.userId ? ctx.url('tickets.time-delete', { id, entryId: e.id }) : '',
      })),
    },
    survey: {
      score: answered ? `${work.score} / 5` : '',
      tone: answered ? (work.score! <= 2 ? 'danger' : work.score === 3 ? 'warning' : 'success') : 'neutral',
      comment: work.comment,
      at: when(work.answeredAt),
      sent: when(work.surveySentAt),
      action: canSurvey && !answered && ['resolved', 'closed'].includes(record.status) ? ctx.url('tickets.survey', { id }) : '',
    },
  }
}
