/**
 * Defter mutabakatı (ADR-0082): cari, kasa ve banka hesaplarının defter bakiyesi finanstakiyle karşılaştırılır. Stok
 * burada yoktur; değer farkı stok modülünde izlenir (ADR-0034).
 */
import { Money, __ } from '@atlas/kernel'
import type { QueryHandlerRegistration } from '@atlas/sdk'
import { GetReconciliation, type ReconciliationDto, type ReconciliationGroupDto, type ReconciliationRowDto } from '../contracts/index.ts'
import type { ControlBalances } from '../domain/month-end.ts'
import { ZERO, local } from '../domain/ledger.ts'
import type { AccountRole } from '../domain/mapping.ts'
import { accountMap, activeOpening, isYearEnd, readLines, type BookLine } from './book.ts'
import { DATE, today, validator, type AccountingDeps } from './deps.ts'
import type { AccountRow } from './rows.ts'

const PARTNER_ROLES: readonly AccountRole[] = ['customer', 'supplier']
const MONEY_ROLES: readonly AccountRole[] = ['cash', 'bank', 'pos', 'credit_card', 'loan']
const MAX_ENTRIES = 5

/** Etkin kuralların bu rollere verdiği hesaplar */
async function accountsOf(deps: AccountingDeps, accounts: ReadonlyMap<string, AccountRow>, roles: readonly AccountRole[]): Promise<AccountRow[]> {
  const ids = new Set((await deps.t.rules.find({ is_active: 1 })).filter((r) => (roles as readonly string[]).includes(r.account_role)).map((r) => r.account_id))
  return [...accounts.values()].filter((a) => ids.has(a.id))
}

/** `date` gününe kadarki bütün satırlar. Açılış fişi önceki yılları taşıdığından okuma son açılıştan başlar. */
async function linesUntil(deps: AccountingDeps, accounts: ReadonlyMap<string, AccountRow>, only: readonly AccountRow[], date: string): Promise<BookLine[]> {
  const lines: BookLine[] = []
  for (const year of await deps.t.years.find({}, { orderBy: [['year', 'desc']] })) {
    if (year.start_date > date) continue
    const to = date < year.end_date ? date : year.end_date
    const own = (await readLines(deps, { year, from: year.start_date, to }, accounts, only)).filter((l) => !isYearEnd(l, ['closing']))
    lines.push(...own)
    const opening = await activeOpening(deps, year.id)
    if (opening && opening.date <= date) break
  }
  return lines
}

const balanceOf = (lines: Iterable<BookLine>) => [...lines].reduce((sum, l) => sum.add(l.debit).subtract(l.credit), ZERO)
const size = (row: ReconciliationRowDto) => Math.abs(Number(row.difference))

function group(key: ReconciliationGroupDto['key'], accounts: readonly AccountRow[], lines: readonly BookLine[], source: ControlBalances): ReconciliationGroupDto {
  const ids = new Set(accounts.map((a) => a.id))
  const own = lines.filter((l) => ids.has(l.account.id))
  const slots = new Map<string, { kind: ReconciliationRowDto['kind']; id: string; code: string; name: string; lines: BookLine[]; source: Money }>()
  for (const l of own) {
    const { partner_id: partner, cashbox_id: cashbox, bank_account_id: bank } = l.row
    const [kind, id] = key === 'partners' ? (['partner', partner ?? ''] as const) : cashbox ? (['cashbox', cashbox] as const) : (['bank', bank ?? ''] as const)
    const slot = id ? `${kind}|${id}` : ''
    const found = slots.get(slot) ?? { kind, id, code: key === 'partners' ? l.row.partner_code : '', name: key === 'partners' ? l.row.partner_name : '', lines: [], source: ZERO }
    found.lines.push(l)
    slots.set(slot, found)
  }
  for (const r of source.rows.filter((x) => (x.kind === 'partner') === (key === 'partners'))) {
    const slot = `${r.kind}|${r.id}`
    slots.set(slot, { ...(slots.get(slot) ?? { kind: r.kind, id: r.id, lines: [] }), code: r.code, name: r.name, source: local(r.balance) })
  }
  const rows = [...slots.values()].map((s): ReconciliationRowDto => {
    const ledger = balanceOf(s.lines)
    const entries = new Map<string, { id: string; number: string; date: string; amount: Money }>()
    for (const l of s.lines.filter((x) => x.entry.source_module !== 'finance')) {
      const e = entries.get(l.entry.id) ?? { id: l.entry.id, number: l.entry.number ?? '', date: l.entry.date, amount: ZERO }
      entries.set(l.entry.id, { ...e, amount: e.amount.add(l.debit).subtract(l.credit) })
    }
    // Ters kaydıyla birlikte sıfırlanan fişler farkı açıklamaz; son girilenler önce gösterilir.
    const manual = [...entries.values()].filter((e) => !e.amount.isZero()).sort((a, b) => (a.date < b.date ? 1 : -1))
    return {
      kind: s.kind,
      id: s.id,
      code: s.code,
      name: s.name,
      ledger: ledger.toDecimalString(),
      source: s.source.toDecimalString(),
      difference: ledger.subtract(s.source).toDecimalString(),
      entries: manual.slice(0, MAX_ENTRIES).map((e) => ({ ...e, amount: e.amount.toDecimalString() })),
      entryCount: manual.length,
    }
  })
  const total = rows.reduce((t, r) => ({ ledger: t.ledger.add(local(r.ledger)), source: t.source.add(local(r.source)) }), { ledger: ZERO, source: ZERO })
  return {
    key,
    accountCodes: accounts.map((a) => a.code),
    ledger: total.ledger.toDecimalString(),
    source: total.source.toDecimalString(),
    difference: total.ledger.subtract(total.source).toDecimalString(),
    rowCount: rows.length,
    rows: rows.filter((r) => size(r)).sort((a, b) => size(b) - size(a)),
  }
}

export async function reconcile(deps: AccountingDeps, date: string): Promise<ReconciliationDto> {
  const source = await deps.close.balances(date)
  const failedEvents = (await deps.t.postingLog.select({ where: { status: 'failed', document_date: { before: `${date}~` } } })).length
  if (!source) return { date, groups: [], financeHidden: true, moneyHidden: true, failedEvents }
  const accounts = await accountMap(deps)
  const [partner, money] = await Promise.all([accountsOf(deps, accounts, PARTNER_ROLES), accountsOf(deps, accounts, MONEY_ROLES)])
  const lines = await linesUntil(deps, accounts, source.moneyHidden ? partner : [...new Map([...partner, ...money].map((a) => [a.id, a])).values()], date)
  const groups = [group('partners', partner, lines, source), ...(source.moneyHidden ? [] : [group('money', money, lines, source)])]
  return { date, groups, financeHidden: false, moneyHidden: source.moneyHidden, failedEvents }
}

export function reconciliationHandlers(deps: AccountingDeps) {
  const get: QueryHandlerRegistration<{ date?: string }, ReconciliationDto> = {
    query: GetReconciliation,
    access: { permission: 'accounting.report.read' },
    validate: validator((r) => {
      const date = r.text('date', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
      return date ? { date } : {}
    }),
    handle: ({ date }, ctx) => reconcile(deps, date ?? today(ctx)),
  }
  return { queries: [get] }
}
