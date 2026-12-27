/**
 * Kasa ve banka hesapları (Modül Kitapçığı finance, "Varlıklar" ve iş kuralı 13). Bakiye, yalnızca
 * ekleme ile büyüyen kasa/banka defterinin (`finance_money_moves`) toplamıdır.
 *
 * Kayıt kuralı "yalnızca sorumlu olduğu kasa": `finance.cash.read-all` izni olmayan kullanıcı
 * sorumlusu kendisi olan ve sorumlusu atanmamış kasaları görür.
 */
import {
  ConflictError,
  DomainError,
  Money,
  NotFoundError,
  ValidationError,
  isValidIban,
  normalizeIban,
  __,
} from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type HandlerContext,
  type InputIssue,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  CanPostOnDate,
  CreateBankAccount,
  CreateCashbox,
  GetBankAccount,
  GetCashbox,
  GetTreasuryLookups,
  ListBankAccounts,
  ListCashboxes,
  UpdateBankAccount,
  UpdateCashbox,
  type AccountDetailInput,
  type AccountMovementsDto,
  type BankAccountDetailDto,
  type BankAccountDto,
  type BankAccountInput,
  type CashboxDetailDto,
  type CashboxDto,
  type CashboxInput,
  type TreasuryLookupsDto,
} from '../contracts/index.ts'
import { BANK_ACCOUNT_TYPES, lowestClosing, type BankAccountType } from '../domain/settlement.ts'
import { DATE, LOCAL_CURRENCY, allowed, today, type FinanceDeps } from './deps.ts'
import type { BankAccountRow, CashboxRow, MoneyMoveRow } from './rows.ts'
import { loadSettings } from './settings.ts'

type Ctx = Omit<HandlerContext, 'publish'>

export type AccountRef = {
  readonly cashboxId?: string | null | undefined
  readonly bankAccountId?: string | null | undefined
}
export type Account = {
  readonly id: string
  readonly name: string
  readonly currency: string
  readonly isActive: boolean
} & ({ readonly kind: 'cashbox' } | { readonly kind: 'bank'; readonly type: BankAccountType })

// --- Erişim -------------------------------------------------------------------------------------

export async function cashboxFilter(ctx: Ctx): Promise<(row: CashboxRow) => boolean> {
  if (await allowed(ctx, 'finance.cash.read-all')) return () => true
  const userId = ctx.principal?.userId
  return (row) => row.responsible_user_id === null || row.responsible_user_id === userId
}

/** Kullanıcının göremediği kasalar (belge listelerini süzmek için). */
export async function hiddenCashboxes(deps: FinanceDeps, ctx: Ctx): Promise<ReadonlySet<string>> {
  const visible = await cashboxFilter(ctx)
  return new Set((await deps.t.cashboxes.find({})).filter((c) => !visible(c)).map((c) => c.id))
}

/** Hesabı yükler; görünmeyen kasa bulunamadı sayılır. */
export async function findAccount(
  deps: FinanceDeps,
  ctx: Ctx,
  ref: AccountRef,
  lock = false
): Promise<Account | undefined> {
  if (ref.cashboxId) {
    const where = { id: ref.cashboxId }
    const c = lock ? await deps.t.cashboxes.lockForUpdate(where) : await deps.t.cashboxes.findOne(where)
    if (!c || !(await cashboxFilter(ctx))(c)) return undefined
    return { kind: 'cashbox', id: c.id, name: c.name, currency: c.currency_code, isActive: c.is_active === 1 }
  }
  if (!ref.bankAccountId) return undefined
  const where = { id: ref.bankAccountId }
  const b = lock ? await deps.t.bankAccounts.lockForUpdate(where) : await deps.t.bankAccounts.findOne(where)
  if (!b) return undefined
  return { kind: 'bank', id: b.id, name: b.name, currency: b.currency_code, isActive: b.is_active === 1, type: b.type }
}

export async function accountNames(deps: FinanceDeps): Promise<(ref: AccountRef) => string> {
  const [boxes, banks] = await Promise.all([deps.t.cashboxes.find({}), deps.t.bankAccounts.find({})])
  const names = new Map([...boxes, ...banks].map((a) => [a.id, a.name]))
  return (ref) => names.get(ref.cashboxId ?? ref.bankAccountId ?? '') ?? ''
}

/** Liste süzgeci: adı metinle başlayan kasa ve banka hesaplarının kayıtları */
export async function accountSearch(deps: FinanceDeps, term: string) {
  const where = { name: { startsWith: term } }
  const [boxes, banks] = await Promise.all([deps.t.cashboxes.select({ where }), deps.t.bankAccounts.select({ where })])
  return [{ cashbox_id: { in: boxes.map((b) => b.id) } }, { bank_account_id: { in: banks.map((b) => b.id) } }]
}

// --- Defter -------------------------------------------------------------------------------------

const signedMove = (m: MoneyMoveRow) =>
  Money.parse(m.amount_in, m.currency_code).subtract(Money.parse(m.amount_out, m.currency_code))

export const movesOf = (deps: FinanceDeps, type: 'cashbox' | 'bank', id: string) =>
  deps.t.moneyMoves.find(
    { account_type: type, account_id: id },
    {
      orderBy: [
        ['date', 'asc'],
        ['created_at', 'asc'],
        ['id', 'asc'],
      ],
    }
  )

export const sumMoves = (moves: readonly MoneyMoveRow[], currency: string) =>
  moves.reduce((s, m) => s.add(signedMove(m)), Money.zero(currency))

/**
 * Deftere hareket yazar. Çıkışta kasa hiçbir günün sonunda eksiye düşemez (iş kuralı 13;
 * ayarla kapatılabilir); banka hesabında (kredi kartı, kredili hesap) sınır yoktur.
 */
export async function addMove(
  deps: FinanceDeps,
  ctx: Ctx,
  account: Account,
  move: {
    direction: 'in' | 'out'
    amount: Money
    /** Belge kuruyla yerel karşılığı */
    local: string
    date: string
    docType: MoneyMoveRow['doc_type']
    docId: string
    docNo: string
    description: string
  }
): Promise<void> {
  const out = move.direction === 'out'
  if (out && account.kind === 'cashbox' && !(await loadSettings(deps)).allowNegativeCash) {
    // İptal edilmiş belge kasayı hiç etkilememiş sayılır: ters kayıt sonraki bir günde olsa da ara günler bozulmaz.
    const all = await movesOf(deps, 'cashbox', account.id)
    const cancelled = new Set(all.filter((m) => m.doc_type.endsWith('_cancel')).map((m) => m.doc_id))
    const moves = all.filter((m) => !cancelled.has(m.doc_id)).map((m) => ({ date: m.date, amount: signedMove(m) }))
    const lowest = lowestClosing(
      [...moves, { date: move.date, amount: move.amount.negate() }],
      move.date,
      account.currency
    )
    if (lowest.isNegative())
      throw new DomainError(
        __('Kasa bakiyesi yetersiz ({name}): bu çıkışla gün sonu bakiyesi {lowest} olur. Kasa eksiye düşemez.', { name: account.name, lowest: lowest.toString() })
      )
  }
  const text = move.amount.toDecimalString()
  await deps.t.moneyMoves.insert({
    id: ctx.newId(),
    company_id: ctx.companyId!,
    account_type: account.kind,
    account_id: account.id,
    date: move.date,
    doc_type: move.docType,
    doc_id: move.docId,
    doc_no: move.docNo,
    description: move.description,
    currency_code: account.currency,
    amount_in: out ? '0.00' : text,
    amount_out: out ? text : '0.00',
    amount_local: move.local,
    created_at: ctx.now().toISOString(),
  })
}

function movements(moves: readonly MoneyMoveRow[], currency: string, from: string, to: string): AccountMovementsDto {
  const opening = sumMoves(
    moves.filter((m) => m.date < from),
    currency
  )
  let running = opening
  let totalIn = Money.zero(currency)
  let totalOut = Money.zero(currency)
  const rows = moves
    .filter((m) => m.date >= from && (!to || m.date <= to))
    .map((m) => {
      running = running.add(signedMove(m))
      totalIn = totalIn.add(Money.parse(m.amount_in, currency))
      totalOut = totalOut.add(Money.parse(m.amount_out, currency))
      return {
        id: m.id,
        date: m.date,
        docType: m.doc_type,
        docId: m.doc_id,
        docNo: m.doc_no,
        description: m.description,
        amountIn: m.amount_in,
        amountOut: m.amount_out,
        balance: running.toDecimalString(),
      }
    })
  return {
    from,
    to,
    opening: opening.toDecimalString(),
    closing: running.toDecimalString(),
    totalIn: totalIn.toDecimalString(),
    totalOut: totalOut.toDecimalString(),
    moves: rows,
  }
}

// --- Dönüşüm ve girdi ---------------------------------------------------------------------------

const toCashbox = (c: CashboxRow, balance: Money): CashboxDto => ({
  id: c.id,
  code: c.code,
  name: c.name,
  currencyCode: c.currency_code,
  responsibleUserId: c.responsible_user_id,
  isActive: c.is_active === 1,
  balance: balance.toDecimalString(),
  version: c.version,
})
const toBank = (b: BankAccountRow, balance: Money | null): BankAccountDto => ({
  id: b.id,
  code: b.code,
  name: b.name,
  bankId: b.bank_id,
  branch: b.branch,
  iban: b.iban,
  accountNo: b.account_no,
  currencyCode: b.currency_code,
  type: b.type,
  isActive: b.is_active === 1,
  balance: balance?.toDecimalString() ?? null,
  version: b.version,
})

const CODE = /^[A-Za-z0-9._-]{1,20}$/
const common = (r: InputReader) => ({
  code: r.text('code', { required: true, pattern: CODE, patternMessage: __('harf, rakam, nokta ve tire') }) ?? '',
  name: r.text('name', { required: true, max: 120 }) ?? '',
  currencyCode: r.text('currencyCode', { pattern: /^[A-Z]{3}$/ }) || LOCAL_CURRENCY,
  isActive: r.bool('isActive') ?? true,
})
const readCashbox = (r: InputReader) => ({
  ...common(r),
  responsibleUserId: r.text('responsibleUserId', { pattern: ID }) || undefined,
})
function readBank(r: InputReader) {
  const iban = normalizeIban(r.text('iban', { max: 42 }) ?? '')
  if (iban && !isValidIban(iban)) r.issues.push({ path: 'iban', message: __('geçersiz IBAN') })
  const type = (r.text('type') || 'current') as BankAccountType
  if (!BANK_ACCOUNT_TYPES.includes(type)) r.issues.push({ path: 'type', message: __('geçersiz') })
  return {
    ...common(r),
    bankId: r.text('bankId', { pattern: ID }) || undefined,
    branch: r.text('branch', { max: 80 }) ?? '',
    iban,
    accountNo: r.text('accountNo', { max: 40 }) ?? '',
    type,
  }
}
const reader =
  <T>(read: (r: InputReader) => T) =>
  (input: unknown) => {
    const r = new InputReader(input)
    const v = read(r)
    r.done()
    return v
  }
const versioned =
  <T>(read: (r: InputReader) => T) =>
  (r: InputReader) => ({
    ...read(r),
    id: r.text('id', { required: true, pattern: ID }) ?? '',
    version: r.int('version', { required: true, min: 1 }) ?? 0,
  })
const readDetail = reader((r) => {
  const date = (path: string) => r.text(path, { pattern: DATE, patternMessage: __('YYYY-AA-GG') }) || undefined
  const from = date('from')
  const to = date('to')
  return {
    id: r.text('id', { required: true, pattern: ID }) ?? '',
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  }
})

const fail = (issues: InputIssue[]) => {
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}
const notFound = (what: string) => new NotFoundError(__('{what} bulunamadı.', { what }))

/** Kasa ve banka kartının ortak denetimleri: kod tekil, para birimi tanımlı ve hareketliyse sabit. */
async function commonIssues(
  deps: FinanceDeps,
  kind: 'cashbox' | 'bank',
  input: { code: string; currencyCode: string },
  before?: { id: string; currency_code: string }
): Promise<InputIssue[]> {
  const issues: InputIssue[] = []
  const table = kind === 'cashbox' ? deps.t.cashboxes : deps.t.bankAccounts
  const same = await table.findOne({ code: input.code })
  if (same && same.id !== before?.id) issues.push({ path: 'code', message: __('bu kod kullanılıyor') })
  if (!(await deps.refs.currencies()).includes(input.currencyCode))
    issues.push({ path: 'currencyCode', message: __('para birimi tanımlı değil') })
  if (before && before.currency_code !== input.currencyCode) {
    const account = kind === 'cashbox' ? { cashbox_id: before.id } : { bank_account_id: before.id }
    const target = kind === 'cashbox' ? { target_cashbox_id: before.id } : { target_bank_account_id: before.id }
    const used =
      (await deps.t.moneyMoves.count({ account_type: kind, account_id: before.id })) +
      (await deps.t.payments.count(account)) +
      (await deps.t.cashEntries.count(account)) +
      (await deps.t.instrumentSlips.count(account)) +
      (await deps.t.cashEntries.count(target))
    if (used) issues.push({ path: 'currencyCode', message: __('kaydı olan hesabın para birimi değiştirilemez') })
  }
  return issues
}

export function accountQueryHandlers(deps: FinanceDeps) {
  const balances = async (kind: 'cashbox' | 'bank') => {
    const groups = new Map<string, MoneyMoveRow[]>()
    for (const m of await deps.t.moneyMoves.find({ account_type: kind })) {
      const list = groups.get(m.account_id)
      if (list) list.push(m)
      else groups.set(m.account_id, [m])
    }
    return (id: string, currency: string) => sumMoves(groups.get(id) ?? [], currency)
  }
  const activeOnly = (all: boolean | undefined) => (all ? {} : { is_active: 1 })
  const readList = reader((r) => ({ includeInactive: r.bool('includeInactive') ?? false }))

  const listCashboxes: QueryHandlerRegistration<{ includeInactive?: boolean }, CashboxDto[]> = {
    query: ListCashboxes,
    access: { permission: 'finance.cash.read' },
    validate: readList,
    async handle(input, ctx) {
      const [rows, balance, visible] = await Promise.all([
        deps.t.cashboxes.find(activeOnly(input.includeInactive), { orderBy: [['code', 'asc']] }),
        balances('cashbox'),
        cashboxFilter(ctx),
      ])
      return rows.filter(visible).map((c) => toCashbox(c, balance(c.id, c.currency_code)))
    },
  }
  const getCashbox: QueryHandlerRegistration<AccountDetailInput, CashboxDetailDto> = {
    query: GetCashbox,
    access: { permission: 'finance.cash.read' },
    validate: readDetail,
    async handle(input, ctx) {
      const c = await deps.t.cashboxes.findOne({ id: input.id })
      if (!c || !(await cashboxFilter(ctx))(c)) throw notFound(__('Kasa'))
      const moves = await movesOf(deps, 'cashbox', c.id)
      return {
        ...toCashbox(c, sumMoves(moves, c.currency_code)),
        movements: movements(moves, c.currency_code, input.from ?? '', input.to ?? ''),
      }
    },
  }
  const listBanks: QueryHandlerRegistration<{ includeInactive?: boolean }, BankAccountDto[]> = {
    query: ListBankAccounts,
    access: { permission: 'finance.bank.read' },
    validate: readList,
    async handle(input, ctx) {
      const [rows, canBalance] = await Promise.all([
        deps.t.bankAccounts.find(activeOnly(input.includeInactive), { orderBy: [['code', 'asc']] }),
        allowed(ctx, 'finance.bank-balance.read'),
      ])
      const balance = canBalance ? await balances('bank') : undefined
      return rows.map((b) => toBank(b, balance ? balance(b.id, b.currency_code) : null))
    },
  }
  const getBank: QueryHandlerRegistration<AccountDetailInput, BankAccountDetailDto> = {
    query: GetBankAccount,
    access: { permission: 'finance.bank.read' },
    validate: readDetail,
    async handle(input, ctx) {
      const b = await deps.t.bankAccounts.findOne({ id: input.id })
      if (!b) throw notFound(__('Banka hesabı'))
      if (!(await allowed(ctx, 'finance.bank-balance.read'))) return { ...toBank(b, null), movements: null }
      const moves = await movesOf(deps, 'bank', b.id)
      return {
        ...toBank(b, sumMoves(moves, b.currency_code)),
        movements: movements(moves, b.currency_code, input.from ?? '', input.to ?? ''),
      }
    },
  }
  const lookups: QueryHandlerRegistration<Record<string, never>, TreasuryLookupsDto> = {
    query: GetTreasuryLookups,
    access: { permission: 'finance.workspace.read' },
    async handle(_input, ctx) {
      const [boxes, visible, accounts, currencies, banks, users] = await Promise.all([
        deps.t.cashboxes.find({ is_active: 1 }, { orderBy: [['code', 'asc']] }),
        cashboxFilter(ctx),
        deps.t.bankAccounts.find({ is_active: 1 }, { orderBy: [['code', 'asc']] }),
        deps.refs.currencies(),
        deps.refs.banks(),
        ctx.principal ? deps.refs.users() : Promise.resolve([]),
      ])
      return {
        accounts: [
          ...boxes.filter(visible).map((c) => ({
            kind: 'cashbox' as const,
            id: c.id,
            code: c.code,
            name: c.name,
            currencyCode: c.currency_code,
            type: 'cash' as const,
          })),
          ...accounts.map((b) => ({
            kind: 'bank' as const,
            id: b.id,
            code: b.code,
            name: b.name,
            currencyCode: b.currency_code,
            type: b.type,
          })),
        ],
        currencies,
        banks,
        users,
      }
    },
  }
  return [listCashboxes, getCashbox, listBanks, getBank, lookups]
}

export function accountCommandHandlers(deps: FinanceDeps) {
  type Ref = { id: string; version: number }
  const CASH = { permission: 'finance.cash.manage' } as const
  const BANK = { permission: 'finance.bank.manage' } as const

  async function saveCashbox(ctx: HandlerContext, input: CashboxInput & Partial<Ref>): Promise<CashboxDto> {
    const before = input.id ? await deps.t.cashboxes.lockForUpdate({ id: input.id }) : undefined
    if (input.id && (!before || !(await cashboxFilter(ctx))(before))) throw notFound(__('Kasa'))
    const currency = input.currencyCode ?? LOCAL_CURRENCY
    const issues = await commonIssues(deps, 'cashbox', { code: input.code, currencyCode: currency }, before)
    const responsible = input.responsibleUserId ?? null
    if (
      responsible &&
      responsible !== before?.responsible_user_id &&
      !(await deps.refs.users()).some((u) => u.id === responsible)
    )
      issues.push({ path: 'responsibleUserId', message: __('kullanıcı bulunamadı') })
    fail(issues)
    const now = ctx.now().toISOString()
    const patch = {
      code: input.code,
      name: input.name,
      currency_code: currency,
      responsible_user_id: responsible,
      is_active: input.isActive === false ? 0 : 1,
      updated_at: now,
    }
    const id = before?.id ?? ctx.newId()
    if (before) await deps.t.cashboxes.updateVersioned({ id }, input.version!, patch)
    else await deps.t.cashboxes.insert({ id, company_id: ctx.companyId!, ...patch, version: 1, created_at: now })
    ctx.audit.resource('finance.cashbox', id)
    return toCashbox((await deps.t.cashboxes.findOne({ id }))!, sumMoves(await movesOf(deps, 'cashbox', id), currency))
  }

  async function saveBank(ctx: HandlerContext, input: BankAccountInput & Partial<Ref>): Promise<BankAccountDto> {
    const before = input.id ? await deps.t.bankAccounts.lockForUpdate({ id: input.id }) : undefined
    if (input.id && !before) throw notFound(__('Banka hesabı'))
    const currency = input.currencyCode ?? LOCAL_CURRENCY
    const type = input.type ?? 'current'
    const issues = await commonIssues(deps, 'bank', { code: input.code, currencyCode: currency }, before)
    if (
      input.bankId &&
      input.bankId !== before?.bank_id &&
      !(await deps.refs.banks()).some((b) => b.id === input.bankId)
    )
      issues.push({ path: 'bankId', message: __('banka bulunamadı') })
    // POS ve kart hesabı bağlı olduğu vadesiz hesabın IBAN'ını taşıyabilir.
    if (input.iban && type === 'current') {
      const same = (await deps.t.bankAccounts.find({ iban: input.iban, type: 'current' })).find(
        (b) => b.id !== before?.id
      )
      if (same) issues.push({ path: 'iban', message: __('bu IBAN "{name}" hesabında kayıtlı', { name: same.name }) })
    }
    fail(issues)
    if (
      before &&
      before.type !== type &&
      ((await deps.t.payments.count({ bank_account_id: before.id })) ||
        (await deps.t.instrumentSlips.count({ bank_account_id: before.id })))
    )
      throw new ConflictError(__('Tahsilat, ödeme veya çek/senet kaydı olan hesabın türü değiştirilemez.'))
    const now = ctx.now().toISOString()
    const patch = {
      code: input.code,
      name: input.name,
      bank_id: input.bankId ?? null,
      branch: input.branch ?? '',
      iban: input.iban ?? '',
      account_no: input.accountNo ?? '',
      currency_code: currency,
      type,
      is_active: input.isActive === false ? 0 : 1,
      updated_at: now,
    }
    const id = before?.id ?? ctx.newId()
    if (before) await deps.t.bankAccounts.updateVersioned({ id }, input.version!, patch)
    else await deps.t.bankAccounts.insert({ id, company_id: ctx.companyId!, ...patch, version: 1, created_at: now })
    ctx.audit.resource('finance.bank-account', id)
    const canBalance = await allowed(ctx, 'finance.bank-balance.read')
    return toBank(
      (await deps.t.bankAccounts.findOne({ id }))!,
      canBalance ? sumMoves(await movesOf(deps, 'bank', id), currency) : null
    )
  }

  const createCashbox: CommandHandlerRegistration<CashboxInput, CashboxDto> = {
    command: CreateCashbox,
    access: CASH,
    validate: reader(readCashbox) as (input: unknown) => CashboxInput,
    handle: (input, ctx) => saveCashbox(ctx, input),
  }
  const updateCashbox: CommandHandlerRegistration<CashboxInput & Ref, CashboxDto> = {
    command: UpdateCashbox,
    access: CASH,
    validate: reader(versioned(readCashbox)) as (input: unknown) => CashboxInput & Ref,
    handle: (input, ctx) => saveCashbox(ctx, input),
  }
  const createBank: CommandHandlerRegistration<BankAccountInput, BankAccountDto> = {
    command: CreateBankAccount,
    access: BANK,
    validate: reader(readBank) as (input: unknown) => BankAccountInput,
    handle: (input, ctx) => saveBank(ctx, input),
  }
  const updateBank: CommandHandlerRegistration<BankAccountInput & Ref, BankAccountDto> = {
    command: UpdateBankAccount,
    access: BANK,
    validate: reader(versioned(readBank)) as (input: unknown) => BankAccountInput & Ref,
    handle: (input, ctx) => saveBank(ctx, input),
  }
  return [createCashbox, updateCashbox, createBank, updateBank]
}

/** İptal tarihi: bugün, belge ileri tarihliyse belge tarihi. */
export const reversalDate = (ctx: Ctx, date: string) => (today(ctx) > date ? today(ctx) : date)

/**
 * İptal, belgenin kendi dönemini ve ters kaydın yazılacağı dönemi etkiler; ikisinden biri kapalıysa yapılamaz
 * (Modül Kitapçığı 03 "Kilitleme ve dönem kapanışı").
 */
export async function requireCancelDates(
  ctx: Ctx,
  document: { readonly date: string; readonly type: string; readonly id: string }
): Promise<void> {
  for (const date of new Set([document.date, reversalDate(ctx, document.date)]))
    await ctx.extensions.require(CanPostOnDate, { date, documentType: document.type, documentId: document.id })
}
