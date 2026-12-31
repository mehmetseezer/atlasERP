/**
 * Kasa fişi, elle girilen banka hareketi ve virman (Modül Kitapçığı finance, "Varlıklar" ve iş
 * kuralı 13): taslak → kesinleşmiş → iptal (ters kayıt). Cariyle olan para hareketi buradan değil
 * tahsilat/ödeme olarak girilir; böylece cari hesap ile kasa ayrışmaz.
 */
import { AuthorizationError, ConflictError, DomainError, Money, NotFoundError, __, translated } from '@atlas/kernel'
import {
  ID,
  InputReader,
  readPageRequest,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type InputIssue,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  BankTransferCancelledV1,
  BankTransferPostedV1,
  CanPostOnDate,
  CancelCashEntry,
  CashPurposeOptions,
  CashEntryCancelledV1,
  CashEntryPostedV1,
  CreateCashEntry,
  DeleteCashEntry,
  GetCashEntry,
  ListCashEntries,
  PostCashEntry,
  UpdateCashEntry,
  PageCashEntries,
  type CashEntryDto,
  type CashEntryInput,
  type CashPurpose,
} from '../contracts/index.ts'
import type { EntryType } from '../domain/settlement.ts'
import { accountNames, addMove, findAccount, hiddenCashboxes, requireCancelDates, reversalDate, accountSearch, type Account } from './accounts.ts'
import { CASH_ENTRY_RESOURCE, CASH_ENTRY_SEQUENCE, allowed, today, type FinanceDeps } from './deps.ts'
import { failOn, localAmount, readAmount, readDate, readId, readRef, validator, type Ref } from './documents.ts'
import { releaseBankLines } from './bank-release.ts'
import type { CashEntryRow } from './rows.ts'

type Ctx = Omit<HandlerContext, 'publish'>
type Accounts = Pick<CashEntryRow, 'cashbox_id' | 'bank_account_id' | 'target_cashbox_id' | 'target_bank_account_id'>

const bankType = (a: Account | undefined) => (a?.kind === 'bank' ? a.type : '')

const TYPES = ['in', 'out', 'transfer'] as const
const LABEL: Record<EntryType, string> = translated({ in: 'Giriş', out: 'Çıkış', transfer: 'Virman' })
/** Handler'a giriş izni; asıl yetki dokunulan hesaplara göre `requireAccounts` ile denetlenir. */
const ENTRY = { permission: 'finance.workspace.read' } as const

const source = (r: Accounts) => ({ cashboxId: r.cashbox_id, bankAccountId: r.bank_account_id })
const target = (r: Accounts) => ({ cashboxId: r.target_cashbox_id, bankAccountId: r.target_bank_account_id })

async function canTouch(ctx: Ctx, r: Accounts, action: 'read' | 'manage'): Promise<boolean> {
  if ((r.cashbox_id || r.target_cashbox_id) && !(await allowed(ctx, `finance.cash.${action}`))) return false
  return !(r.bank_account_id || r.target_bank_account_id) || (await allowed(ctx, `finance.bank.${action}`))
}
async function requireAccounts(ctx: Ctx, r: Accounts) {
  if (!(await canTouch(ctx, r, 'manage')))
    throw new AuthorizationError(__('Bu fişteki kasa veya banka hesabında işlem yapma izniniz yok.'))
}

function toEntry(r: CashEntryRow, name: Awaited<ReturnType<typeof accountNames>>): CashEntryDto {
  return {
    id: r.id,
    number: r.number ?? '',
    date: r.date,
    type: r.type,
    status: r.status,
    cashboxId: r.cashbox_id,
    bankAccountId: r.bank_account_id,
    targetCashboxId: r.target_cashbox_id,
    targetBankAccountId: r.target_bank_account_id,
    accountName: name(source(r)),
    targetName: name(target(r)),
    currencyCode: r.currency_code,
    rate: r.rate,
    amount: r.amount,
    amountLocal: r.amount_local,
    purpose: r.purpose,
    description: r.description,
    cancelReason: r.cancel_reason,
    version: r.version,
  }
}

/** Paranın karşılığı; fişin yönüyle uyumu `purposeIssue` ile denetlenir. */
export function readPurpose(r: InputReader): CashPurpose | undefined {
  const purpose = r.text('purpose') || undefined
  if (purpose && !CashPurposeOptions.some((o) => o.value === purpose)) r.issues.push({ path: 'purpose', message: __('geçersiz') })
  return purpose as CashPurpose | undefined
}
export function purposeIssue(purpose: CashPurpose | undefined, type: EntryType): InputIssue[] {
  if (!purpose) return []
  if (type === 'transfer') return [{ path: 'purpose', message: __('virmanda verilmez') }]
  const { directions } = CashPurposeOptions.find((o) => o.value === purpose)!
  if ((directions as readonly string[]).includes(type)) return []
  return [{ path: 'purpose', message: type === 'in' ? __('giriş fişinde kullanılamaz') : __('çıkış fişinde kullanılamaz') }]
}

const readEntry = (r: InputReader): CashEntryInput => {
  const type = r.text('type', { required: true }) as EntryType
  if (type && !TYPES.includes(type)) r.issues.push({ path: 'type', message: __('geçersiz') })
  const out: Record<string, unknown> = { type, amount: readAmount(r, 'amount') }
  const put = (key: string, value: unknown) => {
    if (value !== undefined) out[key] = value
  }
  put('date', readDate(r, 'date'))
  for (const key of ['cashboxId', 'bankAccountId', 'targetCashboxId', 'targetBankAccountId']) put(key, readId(r, key))
  put('purpose', readPurpose(r))
  put('description', r.text('description', { max: 500 }))
  return out as unknown as CashEntryInput
}

async function load(deps: FinanceDeps, ctx: Ctx, id: string, lock = false): Promise<CashEntryRow> {
  const r = lock ? await deps.t.cashEntries.lockForUpdate({ id }) : await deps.t.cashEntries.findOne({ id })
  const hidden = await hiddenCashboxes(deps, ctx)
  const visible =
    r && !hidden.has(r.cashbox_id ?? '') && !hidden.has(r.target_cashbox_id ?? '') && (await canTouch(ctx, r, 'read'))
  if (!r || !visible) throw new NotFoundError(__('Kasa/banka fişi bulunamadı.'))
  return r
}
const detail = async (deps: FinanceDeps, id: string) =>
  toEntry((await deps.t.cashEntries.findOne({ id }))!, await accountNames(deps))

async function resolve(deps: FinanceDeps, ctx: Ctx, input: CashEntryInput) {
  const issues: InputIssue[] = purposeIssue(input.purpose, input.type)
  const pick = async (path: string, cashboxId?: string, bankAccountId?: string) => {
    if (!!cashboxId === !!bankAccountId) {
      issues.push({ path, message: __('bir kasa ya da banka hesabı seçin') })
      return undefined
    }
    const a = await findAccount(deps, ctx, { cashboxId, bankAccountId })
    if (!a) issues.push({ path, message: __('hesap bulunamadı') })
    else if (!a.isActive) issues.push({ path, message: __('pasif hesap seçilemez') })
    return a
  }
  const from = await pick('account', input.cashboxId, input.bankAccountId)
  if (input.type === 'transfer') {
    const to = await pick('target', input.targetCashboxId, input.targetBankAccountId)
    if (from && to && from.id === to.id) issues.push({ path: 'target', message: __('kaynak ve hedef aynı olamaz') })
    else if (from && to && from.currency !== to.currency)
      issues.push({ path: 'target', message: __('para birimi aynı olmalı ({currency} / {currency2})', { currency: from.currency, currency2: to.currency }) })
  } else if (input.targetCashboxId || input.targetBankAccountId)
    issues.push({ path: 'target', message: __('hedef hesap yalnızca virmanda verilir') })
  failOn(issues)
  const amount = Money.parse(input.amount, from!.currency)
  if (amount.isZero()) failOn([{ path: 'amount', message: __('sıfırdan büyük olmalı') }])
  const date = input.date ?? today(ctx)
  const { rate, local } = await localAmount(deps, amount, date)
  return {
    date,
    type: input.type,
    cashbox_id: input.cashboxId ?? null,
    bank_account_id: input.bankAccountId ?? null,
    target_cashbox_id: input.targetCashboxId ?? null,
    target_bank_account_id: input.targetBankAccountId ?? null,
    currency_code: from!.currency,
    rate,
    amount: amount.toDecimalString(),
    amount_local: local,
    purpose: input.purpose ?? ('' as const),
    description: input.description ?? '',
  }
}

/** Fişin kasa/banka hareketleri; `reverse` iptalin ters kaydıdır. */
async function writeMoves(
  deps: FinanceDeps,
  ctx: Ctx,
  r: CashEntryRow,
  accounts: { from: Account; to?: Account | undefined },
  move: { number: string; date: string; reverse: boolean }
) {
  const amount = Money.parse(r.amount, r.currency_code)
  const base = {
    amount,
    local: r.amount_local,
    date: move.date,
    docType: move.reverse ? ('entry_cancel' as const) : ('entry' as const),
    docId: r.id,
    docNo: move.number,
  }
  const flip = (d: 'in' | 'out') => (move.reverse ? (d === 'in' ? 'out' : 'in') : d)
  const text = `${LABEL[r.type]} ${move.number}${move.reverse ? ' iptali' : ''}${r.description ? `: ${r.description}` : ''}`
  await addMove(deps, ctx, accounts.from, {
    ...base,
    direction: flip(r.type === 'in' ? 'in' : 'out'),
    description: text,
  })
  if (accounts.to) await addMove(deps, ctx, accounts.to, { ...base, direction: flip('in'), description: text })
}

async function lockAccounts(deps: FinanceDeps, ctx: Ctx, r: CashEntryRow) {
  const from = await findAccount(deps, ctx, source(r), true)
  const to = r.type === 'transfer' ? await findAccount(deps, ctx, target(r), true) : undefined
  if (!from || (r.type === 'transfer' && !to)) throw new NotFoundError(__('Fişin kasa veya banka hesabı bulunamadı.'))
  return { from, to }
}

export function cashEntryQueryHandlers(deps: FinanceDeps) {
  const list: QueryHandlerRegistration<{ type?: EntryType }, CashEntryDto[]> = {
    query: ListCashEntries,
    access: ENTRY,
    validate: validator((r) => {
      const type = (r.text('type') || undefined) as EntryType | undefined
      if (type && !TYPES.includes(type)) r.issues.push({ path: 'type', message: __('geçersiz') })
      return type ? { type } : {}
    }),
    async handle(input, ctx) {
      const [rows, name, hidden, cash, bank] = await Promise.all([
        deps.t.cashEntries.find(input.type ? { type: input.type } : {}, {
          orderBy: [
            ['date', 'desc'],
            ['created_at', 'desc'],
          ],
        }),
        accountNames(deps),
        hiddenCashboxes(deps, ctx),
        allowed(ctx, 'finance.cash.read'),
        allowed(ctx, 'finance.bank.read'),
      ])
      return rows
        .filter((r) => cash || !(r.cashbox_id || r.target_cashbox_id))
        .filter((r) => bank || !(r.bank_account_id || r.target_bank_account_id))
        .filter((r) => !hidden.has(r.cashbox_id ?? '') && !hidden.has(r.target_cashbox_id ?? ''))
        .map((r) => toEntry(r, name))
    },
  }
  const page: QueryHandlerRegistration<{ type?: EntryType; grid: PageRequest }, PageResult<CashEntryDto>> = {
    query: PageCashEntries,
    access: ENTRY,
    validate: validator((r) => {
      const type = (r.text('type') || undefined) as EntryType | undefined
      if (type && !TYPES.includes(type)) r.issues.push({ path: 'type', message: __('geçersiz') })
      return { ...(type ? { type } : {}), grid: readPageRequest(r) }
    }),
    async handle(input, ctx) {
      const [name, hidden, cash, bank] = await Promise.all([
        accountNames(deps),
        hiddenCashboxes(deps, ctx),
        allowed(ctx, 'finance.cash.read'),
        allowed(ctx, 'finance.bank.read'),
      ])
      const boxes = cash ? { notIn: [...hidden] } : null
      const found = await tablePage<CashEntryRow>(
        deps.t.cashEntries,
        {
          views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(CASH_ENTRY_RESOURCE) } }], open: [{ status: 'draft' }] },
          where: {
            ...(input.type ? { type: input.type } : {}),
            cashbox_id: boxes,
            target_cashbox_id: boxes,
            ...(bank ? {} : { bank_account_id: null, target_bank_account_id: null }),
          },
          orderBy: [
            ['date', 'desc'],
            ['created_at', 'desc'],
          ],
        },
        input.grid,
        { number: 'number', description: 'description', account: ({ term }) => accountSearch(deps, term) }
      )
      return { ...found, rows: found.rows.map((r) => toEntry(r, name)) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, CashEntryDto> = {
    query: GetCashEntry,
    access: ENTRY,
    validate: validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })),
    async handle(input, ctx) {
      return toEntry(await load(deps, ctx, input.id), await accountNames(deps))
    },
  }
  return [list, page, get]
}

export function cashEntryCommandHandlers(deps: FinanceDeps) {
  const create: CommandHandlerRegistration<CashEntryInput, CashEntryDto> = {
    command: CreateCashEntry,
    access: ENTRY,
    validate: validator(readEntry),
    async handle(input, ctx) {
      const values = await resolve(deps, ctx, input)
      await requireAccounts(ctx, values)
      const now = ctx.now().toISOString()
      const id = ctx.newId()
      await deps.t.cashEntries.insert({
        id,
        company_id: ctx.companyId!,
        number: null,
        status: 'draft',
        ...values,
        cancel_reason: '',
        posted_at: '',
        posted_by: null,
        cancelled_at: '',
        version: 1,
        created_at: now,
        updated_at: now,
      })
      ctx.audit.resource(CASH_ENTRY_RESOURCE, id)
      return detail(deps, id)
    },
  }
  const update: CommandHandlerRegistration<CashEntryInput & Ref, CashEntryDto> = {
    command: UpdateCashEntry,
    access: ENTRY,
    validate: validator((r) => ({ ...readEntry(r), ...readRef(r) })),
    async handle(input, ctx) {
      const r = await load(deps, ctx, input.id, true)
      await requireAccounts(ctx, r)
      if (r.status !== 'draft') throw new ConflictError(__('Kesinleşmiş fiş değiştirilemez; iptal edip yeniden girin.'))
      const values = await resolve(deps, ctx, input)
      await requireAccounts(ctx, values)
      await deps.t.cashEntries.updateVersioned({ id: r.id }, input.version, {
        ...values,
        updated_at: ctx.now().toISOString(),
      })
      ctx.audit.resource(CASH_ENTRY_RESOURCE, r.id)
      return detail(deps, r.id)
    },
  }
  const post: CommandHandlerRegistration<Ref, CashEntryDto> = {
    command: PostCashEntry,
    access: ENTRY,
    validate: validator(readRef),
    async handle(input, ctx) {
      const r = await load(deps, ctx, input.id, true)
      await requireAccounts(ctx, r)
      if (r.status !== 'draft') throw new ConflictError(__('Yalnızca taslak fiş kesinleştirilebilir.'))
      await ctx.extensions.require(CanPostOnDate, { date: r.date, documentType: 'cash_entry', documentId: r.id })
      const accounts = await lockAccounts(deps, ctx, r)
      const passive = [accounts.from, accounts.to].find((a) => a && !a.isActive)
      if (passive) throw new DomainError(__('{name} hesabı pasif; fiş kesinleştirilemez.', { name: passive.name }))
      const number = await ctx.sequences.next(CASH_ENTRY_SEQUENCE.code, { date: r.date })
      const now = ctx.now().toISOString()
      await deps.t.cashEntries.updateVersioned({ id: r.id }, input.version, {
        number,
        status: 'posted',
        posted_at: now,
        posted_by: ctx.principal?.userId ?? null,
        updated_at: now,
      })
      await writeMoves(deps, ctx, r, accounts, { number, date: r.date, reverse: false })
      const requests = await deps.t.paymentRequests.find({ cash_entry_id: r.id })
      const requesters = new Set(requests.map((x) => x.source_type.split('.')[0]!))
      const settles = [...new Set(requests.map((x) => x.source_type))].sort().map((sourceType) => ({
        sourceType,
        amount: requests
          .filter((x) => x.source_type === sourceType)
          .reduce((sum, x) => sum.add(Money.parse(x.amount, r.currency_code)), Money.zero(r.currency_code))
          .toDecimalString(),
      }))
      ctx.publish(r.type === 'transfer' ? BankTransferPostedV1 : CashEntryPostedV1, {
        entryId: r.id,
        entryNo: number,
        type: r.type,
        date: r.date,
        cashboxId: r.cashbox_id,
        bankAccountId: r.bank_account_id,
        targetCashboxId: r.target_cashbox_id,
        targetBankAccountId: r.target_bank_account_id,
        bankAccountType: bankType(accounts.from),
        targetBankAccountType: bankType(accounts.to),
        currencyCode: r.currency_code,
        rate: r.rate,
        amount: r.amount,
        amountLocal: r.amount_local,
        description: r.description,
        ...(requesters.size === 1 ? { requestedBy: [...requesters][0]! } : {}),
        ...(settles.length ? { settles } : {}),
        ...(r.purpose ? { purpose: r.purpose } : {}),
      })
      ctx.audit.resource(CASH_ENTRY_RESOURCE, r.id, {
        status: { before: 'draft', after: 'posted' },
        number: { after: number },
      })
      return detail(deps, r.id)
    },
  }
  const cancel: CommandHandlerRegistration<Ref & { reason: string }, CashEntryDto> = {
    command: CancelCashEntry,
    access: ENTRY,
    validate: validator((r) => ({ ...readRef(r), reason: r.text('reason', { required: true, max: 500 }) ?? '' })),
    async handle(input, ctx) {
      const r = await load(deps, ctx, input.id, true)
      await requireAccounts(ctx, r)
      if (r.status !== 'posted') throw new ConflictError(__('Yalnızca kesinleşmiş fiş iptal edilebilir.'))
      await requireCancelDates(ctx, { date: r.date, type: 'cash_entry', id: r.id })
      const now = ctx.now().toISOString()
      const number = r.number ?? ''
      const date = reversalDate(ctx, r.date)
      await deps.t.cashEntries.updateVersioned({ id: r.id }, input.version, {
        status: 'cancelled',
        cancel_reason: input.reason,
        cancelled_at: now,
        updated_at: now,
      })
      await writeMoves(deps, ctx, r, await lockAccounts(deps, ctx, r), { number, date, reverse: true })
      await releaseBankLines(deps, ctx, r.id)
      // Bu fişle ödenen talepler yeniden ödenebilir.
      await deps.t.paymentRequests.update({ cash_entry_id: r.id }, { status: 'open', cash_entry_id: null, updated_at: now })
      ctx.publish(r.type === 'transfer' ? BankTransferCancelledV1 : CashEntryCancelledV1, {
        entryId: r.id,
        entryNo: number,
        type: r.type,
        date,
        reason: input.reason,
      })
      ctx.audit.resource(CASH_ENTRY_RESOURCE, r.id, {
        status: { before: 'posted', after: 'cancelled' },
        reason: { after: input.reason },
      })
      return detail(deps, r.id)
    },
  }
  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteCashEntry,
    access: ENTRY,
    validate: validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })),
    async handle(input, ctx) {
      const r = await load(deps, ctx, input.id, true)
      await requireAccounts(ctx, r)
      if (r.status !== 'draft')
        throw new ConflictError(__('Yalnızca taslak fiş silinebilir; kesinleşmiş fiş iptal edilir.'))
      await deps.t.cashEntries.delete({ id: r.id })
      ctx.audit.resource(CASH_ENTRY_RESOURCE, r.id, { status: { before: r.status } })
    },
  }
  return [create, update, post, cancel, remove] as const
}
