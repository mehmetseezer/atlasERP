/**
 * Defterlerin ortak okuması: bir mali yılın kesinleşmiş fişleri ve satırları, madde sırasıyla. Tablo erişimi
 * aralık sorgusu yapmadığından dönem dönem okunur; aralık ve devir ayrımı burada yapılır.
 */
import { DomainError, __ } from '@atlas/kernel'
import type { ReportRangeInput } from '../contracts/index.ts'
import { compareEntries, local, type Movement } from '../domain/ledger.ts'
import { monthsOf } from '../domain/periods.ts'
import { yearEndSource, type YearEndStep } from '../domain/year-end.ts'
import { failOn, today, type AccountingDeps, type Ctx } from './deps.ts'
import type { AccountRow, EntryRow, FiscalYearRow, LineRow, PeriodRow } from './rows.ts'

export type BookLine = Movement & { readonly entry: EntryRow; readonly row: LineRow; readonly account: AccountRow }

export interface Range {
  readonly year: FiscalYearRow
  readonly from: string
  readonly to: string
}

/** Boş uçları tamamlar ve aralığın tek mali yıl içinde kaldığını denetler. */
export async function resolveRange(deps: AccountingDeps, ctx: Ctx, input: ReportRangeInput): Promise<Range> {
  const years = await deps.t.years.find({}, { orderBy: [['year', 'desc']] })
  if (!years.length) throw new DomainError(__('Mali yıl açılmamış; defterler ilk mali yılla başlar.'))
  const yearOf = (date: string) => years.find((y) => y.start_date <= date && date <= y.end_date)
  let { from, to } = input
  if (!from && !to) {
    const now = today(ctx)
    const month = monthsOf(yearOf(now)?.year ?? years[0]!.year)[yearOf(now) ? Number(now.slice(5, 7)) - 1 : 11]!
    from = month.startDate
    to = month.endDate
  }
  const year = yearOf(from ?? to!)
  if (!year)
    failOn([{ path: from ? 'from' : 'to', message: __('{to} mali yılı açılmamış', { to: (from ?? to!).slice(0, 4) }) }])
  from ??= year!.start_date
  to ??= year!.end_date
  if (from > to) failOn([{ path: 'to', message: __('bitiş başlangıçtan önce olamaz') }])
  if (to > year!.end_date) failOn([{ path: 'to', message: __('aralık tek mali yıl içinde olmalı') }])
  return { year: year!, from, to }
}

const periodsOf = (deps: AccountingDeps, year: FiscalYearRow) =>
  deps.t.periods.find({ fiscal_year_id: year.id }, { orderBy: [['month', 'asc']] })

/** Dönemin kesinleşmiş (ters kaydedilenler dahil) fişleri, madde sırasıyla */
const postedEntries = async (deps: AccountingDeps, periodId: string) =>
  (await deps.t.entries.find({ period_id: periodId })).filter((e) => e.status !== 'draft').sort(compareEntries)

export const yearEntries = async (deps: AccountingDeps, year: FiscalYearRow, to = year.end_date) => {
  const entries: EntryRow[] = []
  for (const p of await periodsOf(deps, year))
    if (p.start_date <= to) entries.push(...(await postedEntries(deps, p.id)).filter((e) => e.date <= to))
  return entries
}

/**
 * Yıl başından `to` tarihine kadarki satırlar, defter sırasıyla. `accounts` yalnızca bu hesapları okur;
 * dönem başına hesap sayısı kadar sorgu demektir, az hesap için kullanılır.
 */
export async function readLines(
  deps: AccountingDeps,
  { year, from, to }: Range,
  accounts: ReadonlyMap<string, AccountRow>,
  only?: readonly AccountRow[]
): Promise<BookLine[]> {
  const entries = new Map((await yearEntries(deps, year, to)).map((e) => [e.id, e]))
  const order = new Map([...entries.keys()].map((id, i) => [id, i]))
  const rows: LineRow[] = []
  for (const p of (await periodsOf(deps, year)).filter((x) => x.start_date <= to)) {
    const base = { period_id: p.id, is_posted: 1 }
    if (!only) rows.push(...(await deps.t.lines.find(base)))
    else for (const a of only) rows.push(...(await deps.t.lines.find({ ...base, account_id: a.id })))
  }
  return rows
    .filter((r) => entries.has(r.entry_id))
    .sort((a, b) => order.get(a.entry_id)! - order.get(b.entry_id)! || a.sequence - b.sequence)
    .map((row) => {
      const entry = entries.get(row.entry_id)!
      return {
        row,
        entry,
        account: accounts.get(row.account_id)!,
        before: entry.date < from,
        debit: local(row.debit),
        credit: local(row.credit),
      }
    })
}

export const accountMap = async (deps: AccountingDeps) =>
  new Map((await deps.t.accounts.find({}, { orderBy: [['code', 'asc']] })).map((a) => [a.id, a]))

/** Mali yılın geçerli (kesinleşmiş, ters kaydedilmemiş) açılış fişi */
export async function activeOpening(deps: AccountingDeps, fiscalYearId: string): Promise<EntryRow | undefined> {
  for (const p of await deps.t.periods.find({ fiscal_year_id: fiscalYearId }, { orderBy: [['month', 'asc']] })) {
    const found = (await deps.t.entries.find({ period_id: p.id, type: 'opening', status: 'posted' })).find((e) => !e.reversal_of_id)
    if (found) return found
  }
  return undefined
}

/** Önceki yılda kayıt var, bu yıl açılış fişi yok: bakiyeler devredilmemiş. */
export async function openingMissing(deps: AccountingDeps, year: FiscalYearRow): Promise<boolean> {
  const previous = await deps.t.years.findOne({ year: year.year - 1 })
  if (!previous || (await activeOpening(deps, year.id))) return false
  for (const p of await periodsOf(deps, previous)) if (await deps.t.lines.count({ period_id: p.id, is_posted: 1 })) return true
  return false
}

/** Satır yıl sonu kapanışının verilen adımlarından birine mi ait (ters kayıtları dahil) */
export const isYearEnd = (l: BookLine, steps: readonly YearEndStep[]) =>
  l.entry.source_module === 'accounting' && steps.some((s) => l.entry.source_type === yearEndSource(s))

/**
 * Yevmiye madde numaraları (iş kuralı 3): yılın başından itibaren kesintisiz kilitli dönemlerde kesindir ve
 * tarih sırasıyla verilir; ilk açık dönemden sonraki numaralar geri alınır. Kilitleme ve yeniden açmada çağrılır.
 */
export async function renumberJournal(deps: AccountingDeps, period: PeriodRow): Promise<void> {
  const year = (await deps.t.years.findOne({ id: period.fiscal_year_id }))!
  let next = 1
  let final = true
  for (const p of await periodsOf(deps, year)) {
    final &&= p.status === 'locked'
    for (const e of await postedEntries(deps, p.id)) {
      const no = final ? next++ : null
      if (e.journal_no !== no) await deps.t.entries.update({ id: e.id }, { journal_no: no })
    }
  }
}
