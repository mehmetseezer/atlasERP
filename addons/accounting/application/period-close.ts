/** Ay kapanışı (ADR-0082): dönemi kilitlemeden önce yapılacaklar, sırasıyla. Adımlar kayıtlardan bulunur, işaretlenmez. */
import { NotFoundError, __ } from '@atlas/kernel'
import type { QueryHandlerRegistration } from '@atlas/sdk'
import { GetPeriodClose, type CloseStepDto, type CloseStepKeyDto, type CloseStepStateDto, type PeriodCloseDto } from '../contracts/index.ts'
import { periodName } from '../domain/periods.ts'
import { CLOSING_STEPS } from '../domain/year-end.ts'
import { accountMap, isYearEnd, readLines } from './book.ts'
import { readId, today, validator, type AccountingDeps, type Ctx } from './deps.ts'
import { reconcile } from './reconciliation.ts'
import { waitingInstallments } from './recurring.ts'
import type { PeriodRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { reversedBalances } from './statements.ts'
import { offsetStatus } from './vat-offsets.ts'

/** Ekranların kullandığı dönem adı */
export { periodName } from '../domain/periods.ts'

type Item = CloseStepDto['items'][number]
const item = (code: string, text = '', value = ''): Item => ({ code, text, value })
const LISTED = 5

async function stepsOf(deps: AccountingDeps, ctx: Ctx, p: PeriodRow): Promise<CloseStepDto[]> {
  const steps: CloseStepDto[] = []
  const add = (key: CloseStepKeyDto, state: CloseStepStateDto, count = 0, items: readonly Item[] = []) => steps.push({ key, state, count, items: items.slice(0, LISTED) })
  const open = (key: CloseStepKeyDto, items: readonly Item[], count = items.length, state: CloseStepStateDto = 'todo') => add(key, count ? state : 'done', count, items)
  const month = p.start_date.slice(0, 7)
  const year = (await deps.t.years.findOne({ id: p.fiscal_year_id }))!
  const [finance, payroll, depreciation] = await Promise.all([deps.close.finance(p.start_date, p.end_date), deps.close.payroll(month), deps.close.depreciation(month)])

  if (finance) open('documents', finance.open.map((d) => item(d.kind, '', String(d.count))), finance.open.reduce((n, d) => n + d.count, 0))
  for (const [key, state] of [['payroll', payroll], ['depreciation', depreciation]] as const)
    if (state) add(key, state === 'posted' ? 'done' : state === 'open' ? 'todo' : 'check', state === 'posted' ? 0 : 1, [item(state)])
  // Değerleme geçici vergi dönemlerinin sonunda zorunludur, diğer aylarda isteğe bağlıdır.
  if (finance)
    open('revaluation', finance.revaluations.map((r) => item(r.currencyCode, r.rateMissing ? 'rate' : '')), finance.revaluations.length, p.month % 3 ? 'check' : 'todo')
  const waiting = await waitingInstallments(deps, month)
  open('recurring', waiting.map((w) => item(w.date, w.name, w.amount)))

  const failed = await deps.t.postingLog.select({ where: { status: 'failed', document_date: { before: `${p.end_date}~` } } })
  open('events', failed.map((e) => item(e.id, e.source_no, e.error)))
  const drafts = await deps.t.entries.find({ period_id: p.id, status: 'draft' })
  open('drafts', drafts.map((e) => item(e.id, e.description || e.source_no, e.approval_request_id ? 'approval' : '')))

  const { groups } = await reconcile(deps, p.end_date)
  // Kasa ve bankada satırlar birbirini karşılıyorsa (bankası belirtilmemiş açılış gibi) toplam tutuyordur.
  const differing = groups.filter((g) => (g.key === 'partners' ? g.rows.length : Number(g.difference)))
  if (groups.length) open('reconciliation', differing.map((g) => item(g.key, String(g.rows.length), g.difference)))

  const accounts = await accountMap(deps)
  const lines = (await readLines(deps, { year, from: p.start_date, to: p.end_date }, accounts)).filter((l) => !isYearEnd(l, CLOSING_STEPS))
  const reversed = reversedBalances(lines)
  open('reversed', reversed.map((r) => item(r.accountCode, r.accountName, r.amount)), reversed.length, 'check')
  const settings = await loadSettings(deps)
  if (settings.eLedger !== 'none') {
    const manual = new Map<string, { item: Item; documented: boolean }>()
    for (const { entry, row } of lines)
      if (entry.period_id === p.id && !entry.source_module && entry.type !== 'opening' && entry.status === 'posted' && !entry.reversal_of_id)
        manual.set(entry.id, { item: item(entry.id, entry.description, entry.number ?? ''), documented: !!manual.get(entry.id)?.documented || !!(row.document_type && row.document_no) })
    open('document_info', [...manual.values()].filter((m) => !m.documented).map((m) => m.item), undefined, 'check')
  }
  if (await ctx.can('accounting.vat.manage')) {
    const record = await deps.t.vatReturns.findOne({ period_id: p.id })
    add('vat_return', record?.status === 'final' ? 'done' : 'todo', record?.status === 'final' ? 0 : 1, [item(record?.status ?? 'none')])
    const offset = await offsetStatus(deps, p)
    const pending = offset.status === 'pending' || offset.isStale
    add('vat_offset', pending ? 'todo' : 'done', pending ? 1 : 0, [item(offset.isStale ? 'stale' : offset.status)])
  }
  return steps
}

export async function periodClose(deps: AccountingDeps, ctx: Ctx, id: string): Promise<PeriodCloseDto> {
  const p = await deps.t.periods.findOne({ id })
  if (!p) throw new NotFoundError(__('Dönem bulunamadı.'))
  const year = (await deps.t.years.findOne({ id: p.fiscal_year_id }))!
  const earlier = (await deps.t.periods.find({}, { orderBy: [['start_date', 'asc']] })).filter((x) => x.start_date < p.start_date && x.status !== 'locked')
  const used: PeriodRow[] = []
  let earlierEmpty = 0
  for (const x of earlier) {
    if (await deps.t.entries.count({ period_id: x.id })) used.push(x)
    else if (x.fiscal_year_id === p.fiscal_year_id) earlierEmpty++
  }
  return {
    id: p.id,
    name: periodName(p.start_date),
    startDate: p.start_date,
    endDate: p.end_date,
    status: p.status,
    financeLocked: p.locked_modules.split(',').includes('finance'),
    yearClosed: year.status === 'closed',
    ended: p.end_date < today(ctx),
    steps: await stepsOf(deps, ctx, p),
    earlierOpen: used.map((x) => ({ id: x.id, name: periodName(x.start_date) })),
    earlierEmpty,
    version: p.version,
  }
}

export function periodCloseHandlers(deps: AccountingDeps) {
  const get: QueryHandlerRegistration<{ id: string }, PeriodCloseDto> = {
    query: GetPeriodClose,
    access: { permission: 'accounting.report.read' },
    validate: validator(readId),
    handle: ({ id }, ctx) => periodClose(deps, ctx, id),
  }
  return { queries: [get] }
}
