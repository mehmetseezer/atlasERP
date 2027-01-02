/** Açılış bakiyelerinin aktarılması (ADR-0082): eski programın mizanı okunur, hesap ve carilerle eşlenir, taslak açılış fişi yazılır. */
import { DomainError, ValidationError, __, sourceText } from '@atlas/kernel'
import { foldTr, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import type { Money } from '@atlas/kernel'
import { ImportOpeningBalances, PreviewOpeningBalances, type JournalEntryDetailDto, type OpeningInput, type OpeningPreviewDto } from '../contracts/index.ts'
import { LOCAL_CURRENCY } from '../domain/entry.ts'
import { ZERO } from '../domain/ledger.ts'
import { readOpeningTable, totalsOf, type OpeningRow } from './opening-table.ts'
import { accountIssue } from './accounts.ts'
import { activeOpening } from './book.ts'
import { DATE, validator, type AccountingDeps } from './deps.ts'
import { createDraft, entryDetail, requirePeriod, type NewLine } from './entries.ts'
import { findPeriod } from './periods.ts'
import type { AccountRow } from './rows.ts'

const CREATE = { permission: 'accounting.entry.create' } as const
const MAX_CONTENT = 2_000_000

interface Mapped {
  readonly row: OpeningRow
  readonly account: AccountRow | undefined
  readonly partner: { readonly id: string; readonly code: string; readonly name: string } | undefined
  readonly problem: string
}

/** Kodun hesap planındaki kendisi ya da en yakın üstü: eski programın 770.01.001 hesabı burada 770 olabilir. */
function nearest(byCode: ReadonlyMap<string, AccountRow>, code: string): AccountRow | undefined {
  for (let at = code; at; at = at.includes('.') ? at.slice(0, at.lastIndexOf('.')) : '') {
    const found = byCode.get(at)
    if (found) return found
  }
  return undefined
}

async function map(deps: AccountingDeps, { date, content }: OpeningInput): Promise<{ rows: Mapped[]; problem: string }> {
  const table = readOpeningTable(content)
  const fail = (problem: string) => ({ rows: [], problem })
  if (table.problem === 'empty' || (!table.problem && !table.rows.length && !table.unreadable.length)) return fail(__('Tabloda bakiyesi olan hesap bulunamadı.'))
  if (table.problem === 'columns') return fail(__('Başlık satırı bulunamadı. Tabloda "Hesap kodu" ile "Borç bakiye" ve "Alacak bakiye" sütunları olmalı.'))
  if (table.unreadable.length) return fail(__('Tutarı okunamayan satırlar: {lines}', { lines: table.unreadable.slice(0, 10).join(', ') }))
  const period = await findPeriod(deps, date)
  if (!period) return fail(__('{date} mali yılı açılmamış', { date: date.slice(0, 4) }))
  if (await activeOpening(deps, period.fiscal_year_id)) return fail(__('Bu mali yılın açılış fişi kesinleşmiş; ikinci açılış bakiyeleri çoğaltır.'))
  for (const p of await deps.t.periods.find({ fiscal_year_id: period.fiscal_year_id }))
    if (await deps.t.entries.count({ period_id: p.id, type: 'opening', status: 'draft' })) return fail(__('Bu mali yılda taslak açılış fişi var; yeniden aktarmak için önce onu silin.'))

  const costSet = (await deps.t.years.findOne({ id: period.fiscal_year_id }))!.cost_set
  const byCode = new Map((await deps.t.accounts.find({})).map((a) => [a.code, a]))
  const partners = await deps.partners.list()
  const partnerByCode = new Map(partners.map((p) => [foldTr(p.code), p]))
  const byName = new Map<string, typeof partners>()
  for (const p of partners) byName.set(foldTr(p.name).trim(), [...(byName.get(foldTr(p.name).trim()) ?? []), p])
  const rows = table.rows.map((row): Mapped => {
    const account = nearest(byCode, row.code)
    const issue = accountIssue(account, costSet)
    if (issue) return { row, account: undefined, partner: undefined, problem: account ? `${account.code}: ${issue}` : issue }
    const at = (problem: string, partner?: Mapped['partner']): Mapped => ({ row, account, partner, problem })
    if (account!.currency_code && account!.currency_code !== LOCAL_CURRENCY) return at(__('dövizli hesap; bu satırı aktarımdan sonra fişe elle ekleyin'))
    if (account!.requires_cost_center) return at(__('hesap masraf merkezi ister; bu satırı aktarımdan sonra fişe elle ekleyin'))
    if (!account!.requires_partner) return at('')
    const named = byName.get(foldTr(row.name).trim()) ?? []
    const partner = row.partnerCode ? partnerByCode.get(foldTr(row.partnerCode)) : named.length === 1 ? named[0] : undefined
    if (partner) return at('', partner)
    return at(
      row.partnerCode ? __('{code} kodlu cari yok', { code: row.partnerCode })
        : named.length ? __('aynı adla birden çok cari var; tabloya "Cari kodu" sütunu ekleyin')
          : __('bu adla cari yok; cariyi açın ya da tabloya "Cari kodu" sütunu ekleyin')
    )
  })
  return { rows, problem: '' }
}

const readInput = validator((r) => ({
  date: r.text('date', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? '',
  content: r.text('content', { required: true, max: MAX_CONTENT }) ?? '',
}))

export function openingHandlers(deps: AccountingDeps) {
  const preview: QueryHandlerRegistration<OpeningInput, OpeningPreviewDto> = {
    query: PreviewOpeningBalances,
    access: CREATE,
    validate: readInput,
    async handle(input) {
      const { rows, problem } = await map(deps, input)
      const { debit, credit } = totalsOf(rows.map((m) => m.row.balance))
      return {
        rows: rows.map(({ row, account, partner, problem: p }) => {
          const own = totalsOf([row.balance])
          return {
            line: row.line, code: row.code, name: row.name, debit: own.debit.toDecimalString(), credit: own.credit.toDecimalString(),
            accountCode: account?.code ?? '', accountName: account?.name ?? '', partnerName: partner?.name ?? '', problem: p,
          }
        }),
        totalDebit: debit.toDecimalString(),
        totalCredit: credit.toDecimalString(),
        isBalanced: debit.equals(credit),
        problem,
        problemCount: rows.filter((m) => m.problem).length,
      }
    },
  }
  const run: CommandHandlerRegistration<OpeningInput, JournalEntryDetailDto> = {
    command: ImportOpeningBalances,
    access: CREATE,
    validate: readInput,
    async handle(input, ctx) {
      const { rows, problem } = await map(deps, input)
      if (problem) throw new DomainError(problem)
      const bad = rows.filter((m) => m.problem)
      if (bad.length) throw new ValidationError(__('Sorunu olan satırlar var'), bad.map((m) => ({ path: `content.${m.row.line}`, message: m.problem })))
      const period = await requirePeriod(deps, ctx, input.date)
      // Eski programın alt hesapları tek hesapta toplanabilir; fişte hesap ve cari başına tek satır olur.
      const merged = new Map<string, { m: Mapped; balance: Money; codes: Set<string> }>()
      for (const m of rows) {
        const key = `${m.account!.id}|${m.partner?.id ?? ''}`
        const at = merged.get(key) ?? { m, balance: ZERO, codes: new Set<string>() }
        merged.set(key, { ...at, balance: at.balance.add(m.row.balance), codes: at.codes.add(m.row.code) })
      }
      const lines = [...merged.values()]
        .filter((x) => !x.balance.isZero())
        .sort((a, b) => Number(a.balance.isNegative()) - Number(b.balance.isNegative()) || (a.m.account!.code < b.m.account!.code ? -1 : 1))
        .map(({ m, balance, codes }): NewLine => {
          const side = totalsOf([balance])
          const amount = (balance.isNegative() ? balance.negate() : balance).toDecimalString()
          return {
            account_id: m.account!.id, debit: side.debit.toDecimalString(), credit: side.credit.toDecimalString(), currency_code: LOCAL_CURRENCY, amount_currency: amount, rate: '1',
            partner_id: m.partner?.id ?? null, partner_code: m.partner?.code ?? '', partner_name: m.partner?.name ?? '',
            description: (codes.size === 1 && m.row.code !== m.account!.code ? `${m.row.code} ${m.row.name}` : '').slice(0, 300),
            document_type: '', document_no: '', document_date: '', cashbox_id: null, bank_account_id: null, cost_center_id: null,
          }
        })
      const id = await createDraft(deps, ctx, { type: 'opening', date: input.date, description: sourceText('Açılış bakiyeleri') }, period, lines)
      return entryDetail(deps, id)
    },
  }
  return { queries: [preview], commands: [run] }
}
