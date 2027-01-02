/**
 * Düzenli ödemeler (ADR-0081): kira, vergi, SGK, kredi taksiti. Faturasız olan ve kredi taksiti buradan ödenir; kira
 * gibi faturası gelecek ödeme, faturası gelene kadar nakit akışta ve ödeneceklerde görünür.
 */
import { AuthorizationError, ConflictError, DomainError, Money, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, type CommandHandlerRegistration, type HandlerContext, type InputIssue, type InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CreatePlannedPayment,
  DeletePlannedPayment,
  GetPlannedPayment,
  ListPlannedPayments,
  PayPlannedPayment,
  SkipPlannedPayment,
  UpdatePlannedPayment,
  type PlannedPaymentDto,
  type PlannedPaymentInput,
} from '../contracts/index.ts'
import { PURCHASE_TYPES } from '../domain/invoice.ts'
import { PLANNED_FREQUENCIES, PLANNED_KINDS, following, occurrences, type Plan, type PlannedFrequency, type PlannedKind } from '../domain/planned.ts'
import { accountNames, findAccount } from './accounts.ts'
import { purposeIssue, readPurpose } from './cash-entries.ts'
import { LOCAL_CURRENCY, today, type FinanceDeps } from './deps.ts'
import { failOn, readAmount, readDate, readId, readRef, validator, type Ref } from './documents.ts'
import { addDays, printed } from './format.ts'
import { partnerNames } from './invoices.ts'
import type { EntryCommands } from './payment-requests.ts'
import type { PlannedPaymentRow } from './rows.ts'

export const PLANNED_RESOURCE = 'finance.planned-payment'
const READ = { permission: 'finance.payment.read' } as const
const MANAGE = { permission: 'finance.planned-payment.manage' } as const
/** Faturası gelmiş dönemler bu kadar ileriye bakılarak atlanır */
const LOOK_AHEAD_DAYS = 800

const planOf = (r: PlannedPaymentRow): Plan => ({ frequency: r.frequency, nextDate: r.next_date, anchorDay: r.anchor_day, endDate: r.end_date })

/** Planın `until` gününe kadarki ödeme günleri; carinin o ay kesilmiş faturası varsa dönem faturadadır. */
export async function dueDates(deps: FinanceDeps, rows: readonly PlannedPaymentRow[], until: string): Promise<ReadonlyMap<string, readonly string[]>> {
  const partners = [...new Set(rows.flatMap((r) => (r.kind === 'partner' && r.partner_id ? [r.partner_id] : [])))]
  const bills = partners.length
    ? await deps.t.invoices.select({ where: { partner_id: { in: partners }, type: { in: [...PURCHASE_TYPES] }, status: { in: ['draft', 'pending_approval', 'posted'] } } })
    : []
  const months = new Map<string, Set<string>>()
  for (const b of bills) months.set(b.partner_id, (months.get(b.partner_id) ?? new Set()).add(b.invoice_date.slice(0, 7)))
  return new Map(rows.map((r) => [r.id, r.is_active === 1 ? occurrences(planOf(r), until, r.kind === 'partner' ? months.get(r.partner_id ?? '') : undefined) : []]))
}

async function toDtos(deps: FinanceDeps, rows: readonly PlannedPaymentRow[], day: string): Promise<PlannedPaymentDto[]> {
  const ids = [...new Set(rows.flatMap((r) => r.partner_id ?? []))]
  const [names, account, dates] = await Promise.all([
    ids.length ? partnerNames(deps, ids) : new Map<string, { code: string; name: string }>(),
    accountNames(deps),
    dueDates(deps, rows, addDays(day, LOOK_AHEAD_DAYS)),
  ])
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    purpose: r.purpose,
    partnerId: r.partner_id,
    partnerName: names.get(r.partner_id ?? '')?.name ?? '',
    loanAccountId: r.loan_account_id,
    loanAccountName: account({ bankAccountId: r.loan_account_id }),
    amount: r.amount,
    frequency: r.frequency,
    dueDate: dates.get(r.id)?.[0] ?? '',
    nextDate: r.next_date,
    endDate: r.end_date,
    cashboxId: r.cashbox_id,
    bankAccountId: r.bank_account_id,
    accountName: account({ cashboxId: r.cashbox_id, bankAccountId: r.bank_account_id }),
    note: r.note,
    isActive: r.is_active === 1,
    version: r.version,
  }))
}

async function load(deps: FinanceDeps, id: string, lock = false): Promise<PlannedPaymentRow> {
  const r = lock ? await deps.t.plannedPayments.lockForUpdate({ id }) : await deps.t.plannedPayments.findOne({ id })
  if (!r) throw new NotFoundError(__('Düzenli ödeme bulunamadı.'))
  return r
}

export function plannedPaymentQueryHandlers(deps: FinanceDeps) {
  const list: QueryHandlerRegistration<Record<string, never>, PlannedPaymentDto[]> = {
    query: ListPlannedPayments,
    access: READ,
    async handle(_input, ctx) {
      const rows = await toDtos(deps, await deps.t.plannedPayments.find({}), today(ctx))
      const key = (r: PlannedPaymentDto) => `${r.isActive && r.dueDate ? 0 : 1}${r.dueDate}${r.name}`
      return rows.sort((a, b) => key(a).localeCompare(key(b), 'tr'))
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, PlannedPaymentDto> = {
    query: GetPlannedPayment,
    access: READ,
    validate: validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })),
    handle: async ({ id }, ctx) => (await toDtos(deps, [await load(deps, id)], today(ctx)))[0]!,
  }
  return [list, get]
}

function readPlan(r: InputReader): PlannedPaymentInput {
  const kind = r.text('kind', { required: true }) as PlannedKind
  if (kind && !PLANNED_KINDS.includes(kind)) r.issues.push({ path: 'kind', message: __('geçersiz') })
  const frequency = r.text('frequency', { required: true }) as PlannedFrequency
  if (frequency && !PLANNED_FREQUENCIES.includes(frequency)) r.issues.push({ path: 'frequency', message: __('geçersiz') })
  const nextDate = readDate(r, 'nextDate')
  if (!nextDate) r.issues.push({ path: 'nextDate', message: __('zorunlu') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const amount = readAmount(r, 'amount')
  const optional = {
    purpose: readPurpose(r),
    partnerId: readId(r, 'partnerId'),
    loanAccountId: readId(r, 'loanAccountId'),
    endDate: readDate(r, 'endDate'),
    cashboxId: readId(r, 'cashboxId'),
    bankAccountId: readId(r, 'bankAccountId'),
    note: r.text('note', { max: 500 }),
    isActive: r.bool('isActive'),
  }
  return { name, kind, frequency, nextDate: nextDate ?? '', amount, ...Object.fromEntries(Object.entries(optional).filter(([, v]) => v !== undefined)) } as PlannedPaymentInput
}

export function plannedPaymentCommandHandlers(deps: FinanceDeps, entries: EntryCommands) {
  type Ctx = Omit<HandlerContext, 'publish'>
  async function values(ctx: Ctx, input: PlannedPaymentInput, before?: PlannedPaymentRow) {
    const issues: InputIssue[] = []
    if (Money.parse(input.amount, LOCAL_CURRENCY).isZero()) issues.push({ path: 'amount', message: __('sıfırdan büyük olmalı') })
    if (input.endDate && input.endDate < input.nextDate) issues.push({ path: 'endDate', message: __('ödeme gününden önce olamaz') })
    if (input.kind === 'entry') {
      if (!input.purpose) issues.push({ path: 'purpose', message: __('paranın karşılığını seçin') })
      else issues.push(...purposeIssue(input.purpose, 'out'))
    }
    if (input.kind === 'partner' && !(input.partnerId && (await deps.partners.get(input.partnerId)))) issues.push({ path: 'partnerId', message: __('faturası gelecek cariyi seçin') })
    if (input.kind === 'loan') {
      const loan = input.loanAccountId ? await deps.t.bankAccounts.findOne({ id: input.loanAccountId }) : undefined
      if (!loan || loan.type !== 'loan' || loan.currency_code !== LOCAL_CURRENCY) issues.push({ path: 'loanAccountId', message: __('TL kredi hesabı seçin') })
    }
    if (input.cashboxId || input.bankAccountId) {
      const a = await findAccount(deps, ctx, { cashboxId: input.cashboxId, bankAccountId: input.bankAccountId })
      if (!a || a.currency !== LOCAL_CURRENCY || (a.kind === 'bank' && a.type === 'loan')) issues.push({ path: 'account', message: __('TL kasa ya da banka hesabı seçin') })
    }
    failOn(issues)
    return {
      name: input.name,
      kind: input.kind,
      purpose: input.kind === 'entry' ? input.purpose! : ('' as const),
      partner_id: input.kind === 'partner' ? input.partnerId! : null,
      loan_account_id: input.kind === 'loan' ? input.loanAccountId! : null,
      amount: Money.parse(input.amount, LOCAL_CURRENCY).toDecimalString(),
      frequency: input.frequency,
      next_date: input.nextDate,
      // Kısa ayda kayan gün, tarih elle değiştirilmedikçe ayın asıl gününe döner.
      anchor_day: before && before.next_date === input.nextDate ? before.anchor_day : Number(input.nextDate.slice(8)),
      end_date: input.endDate ?? '',
      cashbox_id: input.cashboxId ?? null,
      bank_account_id: input.bankAccountId ?? null,
      note: input.note ?? '',
      is_active: input.isActive === false ? 0 : 1,
      updated_at: ctx.now().toISOString(),
    }
  }
  const detail = async (ctx: Ctx, id: string) => (await toDtos(deps, [await load(deps, id)], today(ctx)))[0]!
  /** Planı sonraki güne taşır; son ödemede plan kapanır. */
  async function advance(ctx: Ctx, r: PlannedPaymentRow, version: number): Promise<string> {
    const next = following(planOf(r))
    await deps.t.plannedPayments.updateVersioned({ id: r.id }, version, { ...(next ? { next_date: next } : { is_active: 0 }), updated_at: ctx.now().toISOString() })
    ctx.audit.resource(PLANNED_RESOURCE, r.id, { nextDate: { before: r.next_date, after: next ?? '' } })
    return next ?? ''
  }

  const create: CommandHandlerRegistration<PlannedPaymentInput, PlannedPaymentDto> = {
    command: CreatePlannedPayment,
    access: MANAGE,
    validate: validator(readPlan),
    async handle(input, ctx) {
      const row = { id: ctx.newId(), company_id: ctx.companyId!, ...(await values(ctx, input)), created_by: ctx.principal?.userId ?? null, version: 1, created_at: ctx.now().toISOString() }
      await deps.t.plannedPayments.insert(row)
      ctx.audit.resource(PLANNED_RESOURCE, row.id)
      return detail(ctx, row.id)
    },
  }
  const update: CommandHandlerRegistration<PlannedPaymentInput & Ref, PlannedPaymentDto> = {
    command: UpdatePlannedPayment,
    access: MANAGE,
    validate: validator((r) => ({ ...readPlan(r), ...readRef(r) })),
    async handle(input, ctx) {
      const before = await load(deps, input.id, true)
      await deps.t.plannedPayments.updateVersioned({ id: input.id }, input.version, await values(ctx, input, before))
      ctx.audit.resource(PLANNED_RESOURCE, input.id)
      return detail(ctx, input.id)
    },
  }
  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeletePlannedPayment,
    access: MANAGE,
    validate: validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })),
    async handle({ id }, ctx) {
      const r = await load(deps, id, true)
      await deps.t.plannedPayments.delete({ id })
      ctx.audit.resource(PLANNED_RESOURCE, id, { name: { before: r.name } })
    },
  }
  const skip: CommandHandlerRegistration<Ref, PlannedPaymentDto> = {
    command: SkipPlannedPayment,
    access: MANAGE,
    validate: validator(readRef),
    async handle({ id, version }, ctx) {
      const r = await load(deps, id, true)
      if (!r.is_active) throw new ConflictError(__('Düzenli ödeme kapalı.'))
      await advance(ctx, r, version)
      await ctx.activity.note(PLANNED_RESOURCE, id, sourceText('{date} dönemi ödenmeden geçildi.', { date: printed.day(r.next_date) }))
      return detail(ctx, id)
    },
  }
  type Pay = Ref & { amount: string; interest?: string; date?: string; cashboxId?: string; bankAccountId?: string }
  const pay: CommandHandlerRegistration<Pay, { cashEntryIds: readonly string[]; nextDate: string }> = {
    command: PayPlannedPayment,
    access: MANAGE,
    validate: validator((r): Pay => {
      const [interest, date, cashboxId, bankAccountId] = [readAmount(r, 'interest', false), readDate(r, 'date'), readId(r, 'cashboxId'), readId(r, 'bankAccountId')]
      return { ...readRef(r), amount: readAmount(r, 'amount'), ...(interest ? { interest } : {}), ...(date ? { date } : {}), ...(cashboxId ? { cashboxId } : {}), ...(bankAccountId ? { bankAccountId } : {}) }
    }),
    async handle({ id, version, amount, interest, date, cashboxId, bankAccountId }, ctx) {
      const r = await load(deps, id, true)
      if (!r.is_active) throw new ConflictError(__('Düzenli ödeme kapalı.'))
      if (r.kind === 'partner') throw new DomainError(__('Bu ödemenin faturası beklenir; fatura gelince ödeme faturadan yapılır.'))
      const account = { ...(cashboxId ? { cashboxId } : {}), ...(bankAccountId ? { bankAccountId } : {}) }
      const payer = await findAccount(deps, ctx, account)
      if (payer && payer.currency !== LOCAL_CURRENCY) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'account', message: __('TL hesabı seçin') }])
      if (r.kind === 'loan' && !(await ctx.can('finance.bank.manage'))) throw new AuthorizationError(__('Kredi taksiti ödemek için banka hareketi girme izni gerekir.'))
      const total = Money.parse(amount, LOCAL_CURRENCY)
      const cost = Money.parse((r.kind === 'loan' && interest) || '0', LOCAL_CURRENCY)
      if (total.isZero()) failOn([{ path: 'amount', message: __('sıfırdan büyük olmalı') }])
      if (cost.compare(total) > 0) failOn([{ path: 'interest', message: __('taksit tutarını aşamaz') }])
      const day = date ?? today(ctx)
      const principal = total.subtract(cost)
      const parts =
        r.kind === 'loan'
          ? [
              ...(principal.isZero() ? [] : [{ type: 'transfer' as const, amount: principal, targetBankAccountId: r.loan_account_id!, description: sourceText('{name}: anapara', { name: r.name }) }]),
              ...(cost.isZero() ? [] : [{ type: 'out' as const, amount: cost, purpose: 'loan_interest' as const, description: sourceText('{name}: faiz', { name: r.name }) }]),
            ]
          : [{ type: 'out' as const, amount: total, purpose: r.purpose as Exclude<typeof r.purpose, ''>, description: r.name }]
      const ids: string[] = []
      for (const { amount: value, ...part } of parts) {
        const entry = await entries.create.handle({ ...part, ...account, date: day, amount: value.toDecimalString() }, ctx)
        await entries.post.handle({ id: entry.id, version: entry.version }, ctx)
        ids.push(entry.id)
      }
      const nextDate = await advance(ctx, r, version)
      await ctx.activity.note(PLANNED_RESOURCE, id, sourceText('{date} dönemi ödendi: {amount}.', { date: printed.day(r.next_date), amount: `${printed.money(total.toDecimalString())} TL` }))
      return { cashEntryIds: ids, nextDate }
    },
  }
  return [create, update, remove, skip, pay]
}
