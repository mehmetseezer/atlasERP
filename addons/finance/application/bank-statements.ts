/**
 * Banka ekstresi ve eşleştirme (Modül Kitapçığı finance, iş kuralı 12, kabul 9). Yükleme yalnızca satırları ve
 * önerileri yazar; tahsilat, ödeme ve fiş kullanıcı satırı onaylayınca açılır. Eşleşme satırı kasa/banka
 * defterindeki tek bir harekete bağlar.
 */
import { AuthorizationError, ConflictError, DomainError, Money, NotFoundError, formatIban, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  maskSecret,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  CountOpenBankLines,
  DeleteBankStatement,
  GetBankLineCandidates,
  GetBankStatement,
  ImportBankStatement,
  ListBankStatements,
  MatchBankLine,
  RefreshBankSuggestions,
  UnmatchBankLine,
  type BankLineCandidatesDto,
  type BankLineDto,
  type BankMatchTarget,
  type CashPurpose,
  type BankStatementDetailDto,
  type BankStatementDto,
  type BankStatementImportResult,
  type CashEntryDto,
  type CashEntryInput,
} from '../contracts/index.ts'
import { suggestAll, type MatchContext, type MatchInvoice, type MatchMove } from '../domain/bank-match.ts'
import { readPurpose } from './cash-entries.ts'
import { findAccount, movesOf, sumMoves } from './accounts.ts'
import { parseStatement } from './bank-files.ts'
import { touchStatement } from './bank-release.ts'
import { allowed, today, type FinanceDeps } from './deps.ts'
import { failOn, readId, readRef, validator, type Ref } from './documents.ts'
import { partnerNames } from './invoices.ts'
import { registerPayment } from './payments.ts'
import { ZERO, type BankLineRow, type BankStatementRow, type LedgerRow, type MoneyMoveRow } from './rows.ts'
import { isDebit } from './settlement.ts'
import { loadSettings } from './settings.ts'

type Ctx = Omit<HandlerContext, 'publish'>
const RECONCILE = { permission: 'finance.bank.reconcile' } as const
const RESOURCE = 'finance.bank-statement'
const LINE_LIMIT = 2000
const IBAN = /\bTR\d{2}(?:\s?\d{4}){5}\s?\d{2}\b/g
const NO_SUGGESTION = { suggested_kind: '', suggested_by: '', suggested_ref: '', suggested_partner_id: '' } as const

interface EntryHandlers {
  readonly create: CommandHandlerRegistration<CashEntryInput, CashEntryDto>
  readonly post: CommandHandlerRegistration<Ref, CashEntryDto>
}

// --- Adaylar ------------------------------------------------------------------------------------

/** Hesabın, iptal edilmemiş ve başka satırla eşleşmemiş defter hareketleri */
async function freeMoves(deps: FinanceDeps, accountId: string): Promise<MoneyMoveRow[]> {
  const [moves, lines] = await Promise.all([
    movesOf(deps, 'bank', accountId),
    deps.t.bankLines.find({ bank_account_id: accountId, match_status: 'matched' }),
  ])
  const used = new Set(lines.map((l) => l.move_id))
  const cancelled = new Set(moves.filter((m) => m.doc_type.endsWith('_cancel')).map((m) => m.doc_id))
  return moves.filter((m) => !used.has(m.id) && !cancelled.has(m.doc_id))
}
const moveAmount = (m: MoneyMoveRow) => Money.parse(m.amount_in, m.currency_code).subtract(Money.parse(m.amount_out, m.currency_code))

const openInvoices = (deps: FinanceDeps, currency: string): Promise<LedgerRow[]> =>
  deps.t.ledger.select({ where: { doc_type: 'invoice', currency_code: currency, residual: { notIn: ZERO } }, orderBy: [['due_date', 'asc']] })
const toInvoice = (e: LedgerRow): MatchInvoice => ({
  id: e.doc_id,
  partnerId: e.partner_id,
  number: e.doc_no,
  dueDate: e.due_date,
  side: isDebit(e) ? 'in' : 'out',
  residual: Money.parse(e.residual, e.currency_code),
})

async function matchContext(deps: FinanceDeps, account: { id: string; currency: string }): Promise<MatchContext> {
  const [settings, moves, invoices, rules, ibans, accounts, payments] = await Promise.all([
    loadSettings(deps),
    freeMoves(deps, account.id),
    openInvoices(deps, account.currency),
    deps.t.bankRules.find({ is_active: 1 }, { orderBy: [['priority', 'asc'], ['created_at', 'asc']] }),
    deps.partners.bankAccounts(),
    deps.t.bankAccounts.find({ is_active: 1, currency_code: account.currency, type: 'current' }),
    deps.t.payments.find({ bank_account_id: account.id, status: 'posted' }),
  ])
  const payer = new Map(payments.map((p) => [p.id, p.partner_id]))
  const partnerByIban = new Map<string, string>()
  const shared = new Set<string>()
  for (const { iban, partnerId } of ibans) {
    if (partnerByIban.has(iban) && partnerByIban.get(iban) !== partnerId) shared.add(iban)
    partnerByIban.set(iban, partnerId)
  }
  for (const iban of shared) partnerByIban.delete(iban)
  return {
    moves: moves.map((m): MatchMove => ({ id: m.id, date: m.date, amount: moveAmount(m), docNo: m.doc_no, partnerId: payer.get(m.doc_id) ?? '' })),
    invoices: invoices.map(toInvoice),
    rules: rules.map((r) => ({ id: r.id, field: r.field, pattern: r.pattern, direction: r.direction, action: r.action, partnerId: r.partner_id, purpose: r.purpose })),
    partnerByIban,
    ownAccounts: new Map(accounts.filter((a) => a.iban && a.id !== account.id).map((a) => [a.iban, a.id])),
    toleranceDays: settings.bankMatchDays,
    toleranceAmount: Money.parse(settings.bankMatchTolerance, account.currency),
  }
}

/** Kararı verilmemiş satırların önerilerini yeniden yazar. */
async function writeSuggestions(deps: FinanceDeps, ctx: Ctx, statement: BankStatementRow, currency: string): Promise<number> {
  const rows = (await deps.t.bankLines.find({ statement_id: statement.id }, { orderBy: [['sequence', 'asc']] })).filter(
    (l) => l.match_status === 'unmatched' || l.match_status === 'suggested'
  )
  const lines = rows.map((row) => ({
    row,
    date: row.date,
    amount: Money.parse(row.amount, currency),
    description: row.description,
    iban: row.counterparty_iban,
    name: row.counterparty_name,
    reference: row.reference,
  }))
  const found = suggestAll(lines, await matchContext(deps, { id: statement.bank_account_id, currency }))
  for (const line of lines) {
    const s = found.get(line)
    const values = s
      ? {
          suggested_kind: s.kind,
          suggested_by: s.by,
          suggested_ref: s.kind === 'move' ? s.moveId : s.kind === 'payment' ? (s.invoiceId ?? '') : s.kind === 'transfer' ? s.accountId : s.kind === 'entry' ? (s.purpose ?? '') : '',
          suggested_partner_id: s.kind === 'payment' ? s.partnerId : '',
        }
      : NO_SUGGESTION
    const { row } = line
    const same = (Object.keys(values) as Array<keyof typeof values>).every((k) => row[k] === values[k])
    if (same) continue
    await deps.t.bankLines.updateVersioned({ id: row.id }, row.version, { ...values, match_status: s ? 'suggested' : 'unmatched', updated_at: ctx.now().toISOString() })
  }
  return found.size
}

// --- Okuma --------------------------------------------------------------------------------------

type Labels = (line: BankLineRow) => string
async function suggestionLabels(deps: FinanceDeps, lines: readonly BankLineRow[]): Promise<Labels> {
  const pending = lines.filter((l) => l.match_status === 'suggested')
  const refs = (kind: BankLineRow['suggested_kind']) => pending.filter((l) => l.suggested_kind === kind && l.suggested_ref).map((l) => l.suggested_ref)
  const [partners, invoices, moves, accounts] = await Promise.all([
    partnerNames(deps, [...new Set(pending.flatMap((l) => (l.suggested_partner_id ? [l.suggested_partner_id] : [])))]),
    deps.t.invoices.select({ where: { id: { in: refs('payment') } } }),
    deps.t.moneyMoves.select({ where: { id: { in: refs('move') } } }),
    deps.t.bankAccounts.select({ where: { id: { in: refs('transfer') } } }),
  ])
  const invoiceNo = new Map(invoices.map((i) => [i.id, i.number ?? '']))
  const move = new Map(moves.map((m) => [m.id, m.description]))
  const account = new Map(accounts.map((a) => [a.id, a.name]))
  return (l) => {
    if (l.suggested_kind === 'move') return move.get(l.suggested_ref) ?? ''
    if (l.suggested_kind === 'transfer') return account.get(l.suggested_ref) ?? ''
    if (l.suggested_kind !== 'payment') return ''
    return [partners.get(l.suggested_partner_id)?.name, invoiceNo.get(l.suggested_ref)].filter(Boolean).join(' · ')
  }
}
function targetOf(l: BankLineRow): BankMatchTarget | null {
  switch (l.suggested_kind) {
    case 'move':
      return { kind: 'move', moveId: l.suggested_ref }
    case 'payment':
      return { kind: 'payment', partnerId: l.suggested_partner_id, ...(l.suggested_ref ? { invoiceId: l.suggested_ref } : {}) }
    case 'transfer':
      return { kind: 'transfer', accountId: l.suggested_ref }
    case 'entry':
      return { kind: 'entry', ...(l.suggested_ref ? { purpose: l.suggested_ref as CashPurpose } : {}) }
    case 'ignore':
      return { kind: 'ignore' }
    default:
      return null
  }
}
function toLine(l: BankLineRow, label: Labels): BankLineDto {
  const target = l.match_status === 'suggested' ? targetOf(l) : null
  return {
    id: l.id,
    date: l.date,
    valueDate: l.value_date,
    amount: l.amount,
    description: l.description,
    counterpartyIban: maskSecret(l.counterparty_iban, 'iban'),
    counterpartyName: l.counterparty_name,
    reference: l.reference,
    status: l.match_status,
    suggestion: target && l.suggested_by ? { target, by: l.suggested_by, label: label(l) } : null,
    matched: l.match_status === 'matched' && l.doc_type ? { docType: l.doc_type, docId: l.doc_id, docNo: l.doc_no, direction: l.amount.startsWith('-') ? 'out' : 'in' } : null,
    version: l.version,
  }
}
const lineDto = async (deps: FinanceDeps, id: string) => {
  const row = (await deps.t.bankLines.findOne({ id }))!
  return toLine(row, await suggestionLabels(deps, [row]))
}

const toStatement = (s: BankStatementRow, account: { name: string; currency_code: string } | undefined, counts: { total: number; open: number }): BankStatementDto => ({
  id: s.id,
  bankAccountId: s.bank_account_id,
  accountName: account?.name ?? '',
  currencyCode: account?.currency_code ?? '',
  format: s.format,
  fileName: s.file_name,
  periodFrom: s.period_from,
  periodTo: s.period_to,
  status: s.status,
  lineCount: counts.total,
  openCount: counts.open,
  version: s.version,
})
const isOpen = (l: BankLineRow) => l.match_status === 'unmatched' || l.match_status === 'suggested'

async function loadStatement(deps: FinanceDeps, id: string, lock = false): Promise<BankStatementRow> {
  const s = lock ? await deps.t.bankStatements.lockForUpdate({ id }) : await deps.t.bankStatements.findOne({ id })
  if (!s) throw new NotFoundError(__('Banka ekstresi bulunamadı.'))
  return s
}

const readKey = (key: string) => validator((r: InputReader) => ({ [key]: r.text(key, { required: true, pattern: ID }) ?? '' }))

export function bankStatementQueryHandlers(deps: FinanceDeps) {
  const list: QueryHandlerRegistration<{ bankAccountId?: string }, BankStatementDto[]> = {
    query: ListBankStatements,
    access: RECONCILE,
    validate: validator((r) => {
      const bankAccountId = readId(r, 'bankAccountId')
      return bankAccountId ? { bankAccountId } : {}
    }),
    async handle({ bankAccountId }) {
      const [rows, accounts] = await Promise.all([
        deps.t.bankStatements.find(bankAccountId ? { bank_account_id: bankAccountId } : {}, { orderBy: [['period_to', 'desc'], ['created_at', 'desc']] }),
        deps.t.bankAccounts.find({}),
      ])
      const names = new Map(accounts.map((a) => [a.id, a]))
      return Promise.all(
        rows.map(async (s) => {
          const [total, unmatched, suggested] = await Promise.all([
            deps.t.bankLines.count({ statement_id: s.id }),
            deps.t.bankLines.count({ statement_id: s.id, match_status: 'unmatched' }),
            deps.t.bankLines.count({ statement_id: s.id, match_status: 'suggested' }),
          ])
          return toStatement(s, names.get(s.bank_account_id), { total, open: unmatched + suggested })
        })
      )
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, BankStatementDetailDto> = {
    query: GetBankStatement,
    access: RECONCILE,
    validate: readKey('id') as unknown as (input: unknown) => { id: string },
    async handle({ id }, ctx) {
      const s = await loadStatement(deps, id)
      const [account, lines, canBalance] = await Promise.all([
        deps.t.bankAccounts.findOne({ id: s.bank_account_id }),
        deps.t.bankLines.find({ statement_id: id }, { orderBy: [['sequence', 'asc']] }),
        allowed(ctx, 'finance.bank-balance.read'),
      ])
      const label = await suggestionLabels(deps, lines)
      const moves = canBalance ? await movesOf(deps, 'bank', s.bank_account_id) : []
      return {
        ...toStatement(s, account, { total: lines.length, open: lines.filter(isOpen).length }),
        openingBalance: canBalance ? s.opening_balance : null,
        closingBalance: canBalance ? s.closing_balance : null,
        bookBalance: canBalance && account ? sumMoves(moves.filter((m) => m.date <= s.period_to), account.currency_code).toDecimalString() : null,
        lines: lines.map((l) => toLine(l, label)),
      }
    },
  }
  const candidates: QueryHandlerRegistration<{ lineId: string }, BankLineCandidatesDto> = {
    query: GetBankLineCandidates,
    access: RECONCILE,
    validate: readKey('lineId') as unknown as (input: unknown) => { lineId: string },
    async handle({ lineId }) {
      const line = await deps.t.bankLines.findOne({ id: lineId })
      const account = line && (await deps.t.bankAccounts.findOne({ id: line.bank_account_id }))
      if (!line || !account) throw new NotFoundError(__('Ekstre satırı bulunamadı.'))
      const amount = Money.parse(line.amount, account.currency_code)
      const [moves, invoices, partners, accounts, label] = await Promise.all([
        freeMoves(deps, account.id),
        openInvoices(deps, account.currency_code),
        deps.partners.list(),
        deps.t.bankAccounts.find({ is_active: 1, currency_code: account.currency_code }, { orderBy: [['name', 'asc']] }),
        suggestionLabels(deps, [line]),
      ])
      const names = new Map(partners.map((p) => [p.id, p.name]))
      const side = amount.isNegative() ? 'out' : 'in'
      return {
        line: toLine(line, label),
        statementId: line.statement_id,
        moves: moves.filter((m) => moveAmount(m).compare(amount) === 0).map((m) => ({ id: m.id, date: m.date, docNo: m.doc_no, description: m.description })),
        // Görülemeyen carinin faturası da gösterilmez.
        invoices: invoices
          .map(toInvoice)
          .filter((i) => i.side === side && names.has(i.partnerId))
          .map((i) => ({ id: i.id, partnerId: i.partnerId, number: i.number, partnerName: names.get(i.partnerId)!, dueDate: i.dueDate, residual: i.residual.toDecimalString() })),
        partners,
        accounts: accounts.filter((a) => a.id !== account.id).map((a) => ({ id: a.id, name: a.name })),
      }
    },
  }
  const count: QueryHandlerRegistration<Record<string, never>, number> = {
    query: CountOpenBankLines,
    access: RECONCILE,
    handle: async () => (await deps.t.bankLines.count({ match_status: 'unmatched' })) + (await deps.t.bankLines.count({ match_status: 'suggested' })),
  }
  return [list, get, candidates, count]
}

// --- Komutlar -----------------------------------------------------------------------------------

function readTarget(r: InputReader): BankMatchTarget {
  const t = r.nested('target')
  const kind = t.text('kind', { required: true }) as BankMatchTarget['kind'] | undefined
  const id = (path: string) => t.text(path, { required: true, pattern: ID }) ?? ''
  let target: BankMatchTarget = { kind: 'ignore' }
  if (kind === 'move') target = { kind, moveId: id('moveId') }
  else if (kind === 'transfer') target = { kind, accountId: id('accountId') }
  else if (kind === 'payment') {
    const invoiceId = readId(t, 'invoiceId')
    target = { kind, partnerId: id('partnerId'), ...(invoiceId ? { invoiceId } : {}) }
  } else if (kind === 'entry') {
    const purpose = readPurpose(t)
    target = { kind, description: t.text('description', { max: 500 }) ?? '', ...(purpose ? { purpose } : {}) }
  }
  else if (kind && kind !== 'ignore') t.issues.push({ path: 'kind', message: __('geçersiz') })
  r.absorb('target', t)
  return target
}

export function bankStatementCommandHandlers(deps: FinanceDeps, entries: EntryHandlers) {
  const importFile: CommandHandlerRegistration<{ bankAccountId: string; fileName: string; content: string }, BankStatementImportResult> = {
    command: ImportBankStatement,
    access: RECONCILE,
    validate: validator((r) => ({
      bankAccountId: r.text('bankAccountId', { required: true, pattern: ID }) ?? '',
      fileName: r.text('fileName', { required: true, max: 200 }) ?? '',
      content: r.text('content', { required: true, max: 6_000_000 }) ?? '',
    })),
    async handle(input, ctx) {
      const account = await deps.t.bankAccounts.lockForUpdate({ id: input.bankAccountId })
      if (!account) throw new NotFoundError(__('Banka hesabı bulunamadı.'))
      const file = parseStatement(input.content)
      if (file.lines.length > LINE_LIMIT) throw new DomainError(__('Bir dosyada en çok {LINE_LIMIT} hareket yüklenebilir; dönemi bölün.', { LINE_LIMIT }))
      if (file.iban && account.iban && file.iban !== account.iban)
        failOn([{ path: 'bankAccountId', message: __('ekstre başka hesabın: {iban}…{iban2}', { iban: formatIban(file.iban).slice(0, 4), iban2: file.iban.slice(-4) }) }])
      if (file.currency && file.currency !== account.currency_code)
        failOn([{ path: 'bankAccountId', message: __('ekstre {currency}, hesap {currency_code}', { currency: file.currency, currency_code: account.currency_code }) }])
      const last = file.lines.reduce((max, l) => (l.date > max ? l.date : max), '')
      if (last > today(ctx)) throw new DomainError(__('Ekstrede ileri tarihli hareket var; tarih sütununu kontrol edin.'))
      const now = ctx.now().toISOString()
      const known = new Set((await deps.t.bankLines.find({ bank_account_id: account.id })).map((l) => l.fingerprint))
      const seen = new Map<string, number>()
      const statementId = ctx.newId()
      let added = 0
      for (const l of file.lines) {
        const amount = Money.parse(l.amount, account.currency_code).toDecimalString()
        // IBAN yalnızca şifreli kolonda açık durur.
        const description = l.description.replace(IBAN, (iban) => maskSecret(iban.replace(/\s/g, ''), 'iban')).slice(0, 500)
        const base = [l.date, amount, l.reference, description].join('|')
        // Aynı gün aynı tutarda iki gerçek hareket olabilir: dosyadaki sırası anahtara girer.
        const nth = (seen.get(base) ?? 0) + 1
        seen.set(base, nth)
        const fingerprint = `${base}|${nth}`
        if (known.has(fingerprint)) continue
        added++
        await deps.t.bankLines.insert({
          id: ctx.newId(),
          company_id: ctx.companyId!,
          statement_id: statementId,
          bank_account_id: account.id,
          sequence: added,
          date: l.date,
          value_date: l.valueDate,
          amount,
          description,
          counterparty_iban: l.iban,
          counterparty_name: l.name.slice(0, 200),
          reference: l.reference.slice(0, 80),
          fingerprint,
          match_status: 'unmatched',
          ...NO_SUGGESTION,
          move_id: null,
          doc_type: '',
          doc_id: '',
          doc_no: '',
          version: 1,
          updated_at: now,
        })
      }
      if (!added) throw new ConflictError(__('Dosyadaki bütün hareketler daha önce yüklenmiş.'))
      const statement: BankStatementRow = {
        id: statementId,
        company_id: ctx.companyId!,
        bank_account_id: account.id,
        format: file.format,
        file_name: input.fileName,
        period_from: file.lines.reduce((min, l) => (l.date < min ? l.date : min), last),
        period_to: last,
        opening_balance: file.opening,
        closing_balance: file.closing,
        status: 'imported',
        created_by: ctx.principal?.userId ?? null,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.bankStatements.insert(statement)
      const suggested = await writeSuggestions(deps, ctx, statement, account.currency_code)
      ctx.audit.resource(RESOURCE, statementId, { lines: { after: added } })
      return { id: statementId, added, skipped: file.lines.length - added, suggested }
    },
  }
  const refresh: CommandHandlerRegistration<{ id: string }, { suggested: number }> = {
    command: RefreshBankSuggestions,
    access: RECONCILE,
    validate: readKey('id') as unknown as (input: unknown) => { id: string },
    async handle({ id }, ctx) {
      const s = await loadStatement(deps, id, true)
      const account = (await deps.t.bankAccounts.findOne({ id: s.bank_account_id }))!
      return { suggested: await writeSuggestions(deps, ctx, s, account.currency_code) }
    },
  }
  const remove: CommandHandlerRegistration<Ref, void> = {
    command: DeleteBankStatement,
    access: RECONCILE,
    validate: validator(readRef),
    async handle({ id }, ctx) {
      await loadStatement(deps, id, true)
      if (await deps.t.bankLines.count({ statement_id: id, match_status: 'matched' }))
        throw new ConflictError(__('Eşleşmiş satırı olan ekstre silinemez; önce eşleşmeleri kaldırın.'))
      await deps.t.bankLines.delete({ statement_id: id })
      await deps.t.bankStatements.delete({ id })
      ctx.audit.resource(RESOURCE, id)
    },
  }

  /** Onaylanan karşılığın defter hareketi; yeni belge gerekiyorsa açılır ve kesinleştirilir. */
  async function resolveMove(ctx: HandlerContext, line: BankLineRow, target: Exclude<BankMatchTarget, { kind: 'ignore' }>): Promise<MoneyMoveRow> {
    if (target.kind === 'move') {
      const move = (await freeMoves(deps, line.bank_account_id)).find((m) => m.id === target.moveId)
      if (!move) throw new ConflictError(__('Bu hareket başka satırla eşleşmiş ya da iptal edilmiş; önerileri yenileyin.'))
      if (moveAmount(move).compare(Money.parse(line.amount, move.currency_code)) !== 0) throw new DomainError(__('Defter hareketinin tutarı ekstre satırıyla aynı değil.'))
      return move
    }
    const out = line.amount.startsWith('-')
    const amount = line.amount.replace('-', '')
    const text = (line.description || line.counterparty_name || line.reference).slice(0, 500)
    let docId: string
    if (target.kind === 'payment') {
      if (!(await allowed(ctx, 'finance.payment.post'))) throw new AuthorizationError(__('Tahsilat ve ödeme kesinleştirme izniniz yok.'))
      const payment = await registerPayment(deps, ctx, {
        direction: out ? 'out' : 'in',
        partnerId: target.partnerId,
        bankAccountId: line.bank_account_id,
        date: line.date,
        amount,
        reference: line.reference,
        notes: text,
        ...(target.invoiceId ? { allocations: [{ invoiceId: target.invoiceId, amount }] } : {}),
        source: { module: 'finance', type: 'bank-line', id: line.id },
      })
      docId = payment.id
    } else {
      const own = { bankAccountId: line.bank_account_id }
      const other = target.kind === 'transfer' ? { bankAccountId: target.accountId } : {}
      const account = target.kind === 'transfer' ? await findAccount(deps, ctx, other) : undefined
      if (target.kind === 'transfer' && !account) throw new NotFoundError(__('Virman yapılacak hesap bulunamadı.'))
      const accounts =
        target.kind === 'entry' ? own : out ? { ...own, targetBankAccountId: target.accountId } : { ...other, targetBankAccountId: line.bank_account_id }
      const entry = await entries.create.handle(
        {
          type: target.kind === 'transfer' ? 'transfer' : out ? 'out' : 'in',
          date: line.date,
          amount,
          description: (target.kind === 'entry' && target.description) || text,
          ...(target.kind === 'entry' && target.purpose ? { purpose: target.purpose } : {}),
          ...accounts,
        },
        ctx
      )
      await entries.post.handle({ id: entry.id, version: entry.version }, ctx)
      docId = entry.id
    }
    return (await deps.t.moneyMoves.findOne({ doc_id: docId, account_type: 'bank', account_id: line.bank_account_id }))!
  }

  async function loadLine(id: string): Promise<BankLineRow> {
    const line = await deps.t.bankLines.lockForUpdate({ id })
    if (!line) throw new NotFoundError(__('Ekstre satırı bulunamadı.'))
    return line
  }
  const match: CommandHandlerRegistration<Ref & { target: BankMatchTarget }, BankLineDto> = {
    command: MatchBankLine,
    access: RECONCILE,
    validate: validator((r) => ({ ...readRef(r), target: readTarget(r) })),
    async handle({ id, version, target }, ctx) {
      const line = await loadLine(id)
      if (!isOpen(line)) throw new ConflictError(__('Bu satırın eşleşmesi zaten yapılmış.'))
      const move = target.kind === 'ignore' ? undefined : await resolveMove(ctx, line, target)
      await deps.t.bankLines.updateVersioned({ id }, version, {
        ...NO_SUGGESTION,
        ...(move
          ? { match_status: 'matched' as const, move_id: move.id, doc_type: move.doc_type as BankLineRow['doc_type'], doc_id: move.doc_id, doc_no: move.doc_no }
          : { match_status: 'ignored' as const }),
        updated_at: ctx.now().toISOString(),
      })
      await touchStatement(deps, ctx, line.statement_id)
      ctx.audit.resource(RESOURCE, line.statement_id, { line: { before: line.match_status, after: move ? move.doc_no : 'ignored' } })
      return lineDto(deps, id)
    },
  }
  const unmatch: CommandHandlerRegistration<Ref, BankLineDto> = {
    command: UnmatchBankLine,
    access: RECONCILE,
    validate: validator(readRef),
    async handle({ id, version }, ctx) {
      const line = await loadLine(id)
      if (isOpen(line)) throw new ConflictError(__('Bu satır eşleşmiş değil.'))
      await deps.t.bankLines.updateVersioned({ id }, version, {
        match_status: 'unmatched',
        move_id: null,
        doc_type: '',
        doc_id: '',
        doc_no: '',
        updated_at: ctx.now().toISOString(),
      })
      await touchStatement(deps, ctx, line.statement_id)
      ctx.audit.resource(RESOURCE, line.statement_id, { line: { before: line.doc_no || 'ignored', after: 'unmatched' } })
      return lineDto(deps, id)
    },
  }
  return [importFile, refresh, remove, match, unmatch]
}
