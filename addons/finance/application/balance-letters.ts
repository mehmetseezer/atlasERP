/** Cari mutabakat mektupları (Modül Kitapçığı finance, "Cari › Mutabakat"). */
import { ConflictError, DomainError, Money, NotFoundError, __ } from '@atlas/kernel'
import { ID, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  AnswerBalanceLetter,
  CreateBalanceLetters,
  GetBalanceLetter,
  ListBalanceCandidates,
  ListBalanceLetters,
  type BalanceCandidateDto,
  type BalanceLetterDetailDto,
  type BalanceLetterDto,
  type BalanceLetterStatus,
  type CurrencyBalanceDto,
} from '../contracts/index.ts'
import { BALANCE_LETTER_RESOURCE, BALANCE_LETTER_SEQUENCE, LEDGER_READ, LOCAL_CURRENCY, today, type FinanceDeps } from './deps.ts'
import { readDate, readRef, validator, type Ref } from './documents.ts'
import { partnerNames } from './invoices.ts'
import type { BalanceLetterRow, LedgerRow } from './rows.ts'
import { isDebit } from './settlement.ts'

const MANAGE = { permission: 'finance.balance-letter.manage' } as const
const STATUSES: readonly BalanceLetterStatus[] = ['open', 'agreed', 'disputed', 'cancelled']
const MAX_PARTNERS = 1000

/** Hareketlerin TL bakiyesi ve sıfır olmayan döviz bakiyeleri */
function balancesOf(entries: readonly LedgerRow[]): { balance: string; currencies: CurrencyBalanceDto[] } {
  let balance = Money.zero(LOCAL_CURRENCY)
  const foreign = new Map<string, Money>()
  for (const e of entries) {
    balance = balance.add(Money.parse(e.debit, LOCAL_CURRENCY)).subtract(Money.parse(e.credit, LOCAL_CURRENCY))
    if (e.currency_code === LOCAL_CURRENCY) continue
    const amount = Money.parse(e.amount_currency, e.currency_code)
    const sum = foreign.get(e.currency_code) ?? Money.zero(e.currency_code)
    foreign.set(e.currency_code, isDebit(e) ? sum.add(amount) : sum.subtract(amount))
  }
  return {
    balance: balance.toDecimalString(),
    currencies: [...foreign]
      .filter(([, v]) => !v.isZero())
      .map(([currencyCode, v]) => ({ currencyCode, balance: v.toDecimalString() }))
      .sort((a, b) => a.currencyCode.localeCompare(b.currencyCode)),
  }
}

const toDto = (r: BalanceLetterRow, partnerName: string): BalanceLetterDto => ({
  id: r.id,
  number: r.number,
  partnerId: r.partner_id,
  partnerName,
  date: r.date,
  balance: r.balance,
  currencies: JSON.parse(r.currencies) as CurrencyBalanceDto[],
  status: r.status,
  answerDate: r.answer_date,
  answerBalance: r.answer_balance,
  answerNote: r.answer_note,
  version: r.version,
})
const nameOf = async (deps: FinanceDeps, id: string) => (await partnerNames(deps, [id])).get(id)?.name ?? ''

/** O gün için geçerli mektuplar, cariye göre */
const lettersAt = async (deps: FinanceDeps, date: string) =>
  new Map((await deps.t.balanceLetters.find({ date })).filter((l) => l.status !== 'cancelled').map((l) => [l.partner_id, l.number]))

export function balanceLetterQueryHandlers(deps: FinanceDeps) {
  const candidates: QueryHandlerRegistration<{ date: string }, BalanceCandidateDto[]> = {
    query: ListBalanceCandidates,
    access: LEDGER_READ,
    validate: validator((r) => {
      const date = readDate(r, 'date')
      if (!date) r.issues.push({ path: 'date', message: __('zorunlu') })
      return { date: date ?? '' }
    }),
    async handle({ date }) {
      const entries = (await deps.t.ledger.find({})).filter((e) => e.date <= date)
      const [names, letters] = await Promise.all([partnerNames(deps), lettersAt(deps, date)])
      return [...Map.groupBy(entries, (e) => e.partner_id)]
        .map(([partnerId, rows]) => ({
          partnerId,
          partnerCode: names.get(partnerId)?.code ?? '',
          partnerName: names.get(partnerId)?.name ?? '',
          ...balancesOf(rows),
          letterNo: letters.get(partnerId) ?? '',
        }))
        .filter((c) => c.partnerName && (Number(c.balance) !== 0 || c.currencies.length > 0))
        .sort((a, b) => a.partnerName.localeCompare(b.partnerName, 'tr'))
    },
  }
  const list: QueryHandlerRegistration<{ status?: BalanceLetterStatus }, BalanceLetterDto[]> = {
    query: ListBalanceLetters,
    access: LEDGER_READ,
    validate: validator((r) => {
      const status = r.text('status') as BalanceLetterStatus | undefined
      if (status && !STATUSES.includes(status)) r.issues.push({ path: 'status', message: __('geçersiz') })
      return status ? { status } : {}
    }),
    async handle(where) {
      const rows = await deps.t.balanceLetters.find(where, { orderBy: [['date', 'desc'], ['number', 'desc']], limit: 500 })
      const names = await partnerNames(deps, [...new Set(rows.map((r) => r.partner_id))])
      return rows.map((r) => toDto(r, names.get(r.partner_id)?.name ?? ''))
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, BalanceLetterDetailDto> = {
    query: GetBalanceLetter,
    access: LEDGER_READ,
    validate: validator((r) => ({ id: r.text('id', { required: true, pattern: ID }) ?? '' })),
    async handle({ id }) {
      const r = await deps.t.balanceLetters.findOne({ id })
      if (!r) throw new NotFoundError(__('Mutabakat mektubu bulunamadı.'))
      const [partner, company, entries] = await Promise.all([deps.partners.get(r.partner_id), deps.refs.company(), deps.t.ledger.find({ partner_id: r.partner_id })])
      const now = balancesOf(entries.filter((e) => e.date <= r.date)).balance
      const { taxNumber, nationalId, foreignTaxId } = (partner?.taxProfile ?? {}) as Record<string, string | undefined>
      return {
        ...toDto(r, partner?.name ?? ''),
        partnerEmail: partner?.email ?? '',
        partnerTaxNumber: (taxNumber ?? '') || (nationalId ?? '') || (foreignTaxId ?? ''),
        currentBalance: now === r.balance ? '' : now,
        company,
      }
    },
  }
  return [candidates, list, get]
}

export function balanceLetterCommandHandlers(deps: FinanceDeps) {
  const create: CommandHandlerRegistration<{ date: string; partnerIds: readonly string[] }, { created: number; skipped: number }> = {
    command: CreateBalanceLetters,
    access: MANAGE,
    validate: validator((r) => {
      const date = readDate(r, 'date')
      if (!date) r.issues.push({ path: 'date', message: __('zorunlu') })
      const partnerIds = [...new Set(r.list('partnerIds', { pattern: ID, max: MAX_PARTNERS }))]
      if (!partnerIds.length) r.issues.push({ path: 'partnerIds', message: __('en az bir cari seçin') })
      return { date: date ?? '', partnerIds }
    }),
    async handle({ date, partnerIds }, ctx) {
      if (date > today(ctx)) throw new DomainError(__('İleri tarihli bakiye için mektup hazırlanamaz.'))
      const letters = await lettersAt(deps, date)
      const names = await partnerNames(deps, partnerIds)
      let created = 0
      for (const partnerId of partnerIds) {
        if (letters.has(partnerId)) continue
        if (!names.has(partnerId)) throw new NotFoundError(__('Cari bulunamadı.'))
        const { balance, currencies } = balancesOf((await deps.t.ledger.find({ partner_id: partnerId })).filter((e) => e.date <= date))
        const now = ctx.now().toISOString()
        const row: BalanceLetterRow = {
          id: ctx.newId(),
          company_id: ctx.companyId!,
          number: await ctx.sequences.next(BALANCE_LETTER_SEQUENCE.code, { date }),
          partner_id: partnerId,
          date,
          balance,
          currencies: JSON.stringify(currencies),
          status: 'open',
          answer_date: '',
          answer_balance: '',
          answer_note: '',
          created_by: ctx.principal?.userId ?? null,
          version: 1,
          created_at: now,
          updated_at: now,
        }
        await deps.t.balanceLetters.insert(row)
        ctx.audit.resource(BALANCE_LETTER_RESOURCE, row.id, { number: { after: row.number } })
        created++
      }
      return { created, skipped: partnerIds.length - created }
    },
  }
  type Answer = Ref & { status: BalanceLetterStatus; answerBalance?: string; note?: string }
  const answer: CommandHandlerRegistration<Answer, BalanceLetterDto> = {
    command: AnswerBalanceLetter,
    access: MANAGE,
    validate: validator((r) => {
      const status = (r.text('status', { required: true }) ?? '') as BalanceLetterStatus
      if (status && !STATUSES.includes(status)) r.issues.push({ path: 'status', message: __('geçersiz') })
      const balance = r.text('answerBalance', { pattern: /^-?\d{1,12}(?:[.,]\d{1,2})?$/, patternMessage: __('binlik ayırıcı olmadan, en çok 2 ondalıklı tutar') })
      const note = r.text('note', { max: 1000 })
      return { ...readRef(r), status, ...(balance ? { answerBalance: balance.replace(',', '.') } : {}), ...(note ? { note } : {}) }
    }),
    async handle(input, ctx) {
      const r = await deps.t.balanceLetters.lockForUpdate({ id: input.id })
      if (!r) throw new NotFoundError(__('Mutabakat mektubu bulunamadı.'))
      if (r.status === 'cancelled') throw new ConflictError(__('Mektup iptal edilmiş.'))
      const disputed = input.status === 'disputed'
      const patch = {
        status: input.status,
        answer_date: input.status === 'agreed' || disputed ? today(ctx) : '',
        answer_balance: disputed && input.answerBalance ? Money.parse(input.answerBalance, LOCAL_CURRENCY).toDecimalString() : '',
        answer_note: input.note ?? '',
        updated_at: ctx.now().toISOString(),
      }
      const version = await deps.t.balanceLetters.updateVersioned({ id: r.id }, input.version, patch)
      ctx.audit.resource(BALANCE_LETTER_RESOURCE, r.id, { status: { before: r.status, after: input.status } })
      return toDto({ ...r, ...patch, version }, await nameOf(deps, r.partner_id))
    },
  }
  return [create, answer]
}
