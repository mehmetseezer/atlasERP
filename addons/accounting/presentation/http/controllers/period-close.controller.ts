/** Genel muhasebe · Dönem · Ay kapanışı: yapılacaklar sırayla ve dönem kilidi (ADR-0082). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetPeriodClose } from '../../../contracts/index.ts'
import type { FormFailure } from '../form-errors.ts'
import { dmy, str } from '../form-errors.ts'
import { PERIOD_STATUS } from '../labels.ts'
import { closeTodos, doneSteps } from '../signals.ts'

export async function page(ctx: HttpRequestContext, failure?: FormFailure): Promise<HttpResponse> {
  const id = ctx.params.id!
  const [p, canLock, canReopen] = await Promise.all([ctx.queries.ask(GetPeriodClose, { id }), ctx.can('accounting.period.lock'), ctx.can('accounting.period.reopen')])
  const todos = closeTodos(ctx, p)
  const required = p.steps.filter((s) => s.state === 'todo').length
  const saved = failure ? '' : str(ctx.query.saved) === 'lock' ? __('Dönem kilidi kaydedildi.') : str(ctx.query.saved) === 'reopen' ? __('Dönem yeniden açıldı.') : ''
  const open = !p.yearClosed && p.status !== 'locked'
  return respond.view(
    'accounting::periods/close',
    {
      ...(failure ? { failure } : {}),
      ...(saved ? { saved } : {}),
      name: p.name,
      range: `${dmy(p.startDate)} – ${dmy(p.endDate)}`,
      badge: PERIOD_STATUS[p.status],
      status: p.status,
      version: p.version,
      ended: p.ended,
      locked: p.status === 'locked',
      todos,
      required,
      done: doneSteps(p),
      progress: { done: p.steps.length - todos.length, total: p.steps.length },
      earlier: p.earlierOpen.map((e) => ({ name: e.name, href: ctx.url('periods.show', { id: e.id }) })),
      canLock: canLock && open && p.ended,
      canReopen: canReopen && !p.yearClosed && p.status !== 'open',
      confirm: [
        required ? __('{count} iş yapılmadı.', { count: required }) : '',
        __('Kilitlenen döneme kayıt girilemez; önceki ayların hepsi kilitliyse yevmiye madde numaraları kesinleşir.'),
        p.earlierEmpty ? __('Fişi olmayan {count} önceki ay da birlikte kilitlenir.', { count: p.earlierEmpty }) : '',
      ].filter(Boolean).join(' '),
      links: { index: ctx.url('periods.index'), lock: ctx.url('periods.lock', { id }), reopen: ctx.url('periods.reopen', { id }) },
    },
    failure ? 422 : 200
  )
}
export const show = (ctx: HttpRequestContext) => page(ctx)
