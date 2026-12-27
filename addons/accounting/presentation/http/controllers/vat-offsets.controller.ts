/** Genel muhasebe · Vergi · KDV mahsubu: dönem listesi, önizleme, oluşturma ve iptal. */
import { __, translated } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { CancelVatOffset, CreateVatOffset, GetVatOffset, ListVatOffsets } from '../../../contracts/index.ts'
import { formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { VAT_OFFSET_STATUS } from '../labels.ts'

const amount = (v: string) => (/[1-9]/.test(v) ? trMoney(v) : '')

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const year = /^20\d{2}$/.test(str(ctx.query.year)) ? Number(ctx.query.year) : undefined
  const periods = await ctx.queries.ask(ListVatOffsets, year ? { year } : {})
  const canEntry = await ctx.can('accounting.entry.read')
  const today = localDate(new Date())
  const shown = Number(periods[0]?.endDate.slice(0, 4) ?? year ?? today.slice(0, 4))
  const self = ctx.url('vat-offsets.index')
  return respond.view('accounting::vat-offsets/index', {
    year: shown,
    links: { previous: `${self}?year=${shown - 1}`, next: `${self}?year=${shown + 1}` },
    rows: periods.map((p) => ({
      name: p.periodName,
      badge: p.endDate > today && p.status !== 'done' ? { text: __('Dönem sürüyor'), variant: 'neutral' } : VAT_OFFSET_STATUS[p.status],
      isStale: p.isStale,
      entry: p.entry ? { number: p.entry.number, href: canEntry ? ctx.url('entries.show', { id: p.entry.id }) : '' } : null,
      href: ctx.url('vat-offsets.show', { id: p.periodId }),
    })),
  })
}

const SAVED: Record<string, string> = translated({
  create: 'KDV mahsubu fişi oluşturuldu ve kesinleşti.',
  cancel: 'KDV mahsubu iptal edildi; ters fişi oluştu.',
})

async function page(ctx: HttpRequestContext, failure?: FormFailure): Promise<HttpResponse> {
  const id = ctx.params.id!
  const [v, canEntry] = await Promise.all([
    ctx.queries.ask(GetVatOffset, { periodId: id }),
    ctx.can('accounting.entry.read'),
  ])
  const saved = failure ? undefined : SAVED[str(ctx.query.saved)]
  return respond.view(
    'accounting::vat-offsets/show',
    {
      ...(failure ? { failure } : {}),
      ...(saved ? { saved } : {}),
      reason: failure ? str(ctx.body.reason) : '',
      name: v.periodName,
      done: v.status === 'done',
      badge: VAT_OFFSET_STATUS[v.status],
      isStale: v.isStale,
      problem: v.problem,
      earlierPending: v.earlierPending.join(', '),
      draftCount: v.draftCount,
      failedEventCount: v.failedEventCount,
      canCreate: v.status === 'pending' && !v.problem,
      canCancel: v.status === 'done' && !v.problem,
      entry: v.entry ? { number: v.entry.number, href: canEntry ? ctx.url('entries.show', { id: v.entry.id }) : '' } : null,
      tiles: [
        { title: __('Hesaplanan KDV (391)'), value: trMoney(v.outputVat), icon: 'ti ti-arrow-up' },
        { title: __('İndirilecek KDV (191)'), value: trMoney(v.inputVat), icon: 'ti ti-arrow-down' },
        { title: __('Önceki dönemden kullanılan (190)'), value: trMoney(v.carriedUsed), icon: 'ti ti-history' },
        /[1-9]/.test(v.carriedForward)
          ? { title: __('Devreden KDV (190)'), value: trMoney(v.carriedForward), icon: 'ti ti-arrow-forward' }
          : { title: __('Ödenecek KDV (360)'), value: trMoney(v.payable), icon: 'ti ti-receipt-2' },
      ],
      lines: v.lines.map((l) => ({ ...l, debit: amount(l.debit), credit: amount(l.credit) })),
      links: {
        index: `${ctx.url('vat-offsets.index')}?year=${v.endDate.slice(0, 4)}`,
        create: ctx.url('vat-offsets.create', { id }),
        cancel: ctx.url('vat-offsets.cancel', { id }),
      },
    },
    failure ? 422 : 200
  )
}
export const show = (ctx: HttpRequestContext) => page(ctx)

async function run(ctx: HttpRequestContext, saved: string, action: () => Promise<unknown>): Promise<HttpResponse> {
  try {
    await action()
  } catch (error) {
    // Dönem kilidinin gerekçesi `date` alanındadır; ekranda tarih alanı yoktur.
    const failure = formFailure(error)
    return page(ctx, failure.fields.date ? { ...failure, message: failure.fields.date } : failure)
  }
  return respond.redirect(`${ctx.url('vat-offsets.show', { id: ctx.params.id! })}?saved=${saved}`)
}
export const create = (ctx: HttpRequestContext) =>
  run(ctx, 'create', () => ctx.commands.dispatch(CreateVatOffset, { periodId: ctx.params.id! }))
export const cancel = (ctx: HttpRequestContext) =>
  run(ctx, 'cancel', () =>
    ctx.commands.dispatch(CancelVatOffset, { periodId: ctx.params.id!, reason: str(ctx.body.reason) })
  )
