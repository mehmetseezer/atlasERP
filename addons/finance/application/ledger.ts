/**
 * Cari hareket sorguları (Modül Kitapçığı finance, "Sözleşmeler" ve iş kuralları 7, 11): bakiye,
 * risk kullanımı, bakiye listesi ve cari ekstre. Defter yalnızca ekleme ile değişir; bakiye
 * hareketlerin toplamıdır (yerel para, borç − alacak).
 */
import { Money, __ } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetPartnerBalance,
  GetPartnerBalanceSummary,
  GetPartnerExposure,
  GetPartnerStatement,
  ListPartnerBalances,
  type PartnerBalanceDto,
  type PartnerBalanceRowDto,
  type PartnerBalanceSummaryDto,
  type PartnerExposureDto,
  type PartnerStatementDto,
} from '../contracts/index.ts'
import { openSlicesAt, overdueOf } from './aging.ts'
import { DATE, BALANCE_READ, LEDGER_READ, LOCAL_CURRENCY, today, type FinanceDeps } from './deps.ts'
import { instrumentRisk } from './instruments.ts'
import { partnerNames } from './invoices.ts'
import type { LedgerRow } from './rows.ts'
import { isDebit } from './settlement.ts'

const money = (text: string) => Money.parse(text || '0', LOCAL_CURRENCY)
const zero = () => Money.zero(LOCAL_CURRENCY)

/** Hareketin bakiyeye etkisi (yerel): borç − alacak. */
const signed = (e: Pick<LedgerRow, 'debit' | 'credit'>) => money(e.debit).subtract(money(e.credit))

/** Borç ve alacak tutarı: para birimi verilirse belge tutarı, verilmezse yerel karşılığı. */
function sidesOf(e: LedgerRow, currency?: string): { debit: Money; credit: Money } {
  if (!currency) return { debit: money(e.debit), credit: money(e.credit) }
  const amount = Money.parse(e.amount_currency, currency)
  const none = Money.zero(currency)
  return isDebit(e) ? { debit: amount, credit: none } : { debit: none, credit: amount }
}

/** Dönemin açılışı, borç ve alacak toplamı ve kapanışı. */
function periodOf(rows: readonly LedgerRow[], from: string, to: string, currency?: string) {
  const none = Money.zero(currency ?? LOCAL_CURRENCY)
  let [opening, debit, credit] = [none, none, none]
  for (const e of rows) {
    const s = sidesOf(e, currency)
    if (e.date < from) opening = opening.add(s.debit).subtract(s.credit)
    else if (e.date <= to) {
      debit = debit.add(s.debit)
      credit = credit.add(s.credit)
    }
  }
  return { opening, debit, credit, closing: opening.add(debit).subtract(credit) }
}

export async function partnerBalance(deps: FinanceDeps, partnerId: string, date: string): Promise<PartnerBalanceDto> {
  const entries = (await deps.t.ledger.find({ partner_id: partnerId })).filter((e) => e.date <= date)
  const byCurrency = new Map<string, Money>()
  let balance = zero()
  for (const e of entries) {
    balance = balance.add(signed(e))
    const amount = Money.parse(e.amount_currency, e.currency_code)
    const prev = byCurrency.get(e.currency_code) ?? Money.zero(e.currency_code)
    byCurrency.set(e.currency_code, money(e.debit).isZero() ? prev.subtract(amount) : prev.add(amount))
  }
  return {
    partnerId,
    date,
    balance: balance.toDecimalString(),
    overdue: overdueOf(await openSlicesAt(deps, entries, date, partnerId), date).toDecimalString(),
    currencies: [...byCurrency.entries()]
      .filter(([, v]) => !v.isZero())
      .map(([currencyCode, v]) => ({ currencyCode, balance: v.toDecimalString() })),
  }
}

export function ledgerQueryHandlers(deps: FinanceDeps) {
  const balance: QueryHandlerRegistration<{ partnerId: string; date?: string }, PartnerBalanceDto> = {
    query: GetPartnerBalance,
    access: LEDGER_READ,
    validate(input) {
      const r = new InputReader(input)
      const partnerId = r.text('partnerId', { required: true, pattern: ID }) ?? ''
      const date = r.text('date', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
      r.done()
      return date ? { partnerId, date } : { partnerId }
    },
    handle: (input, ctx) => partnerBalance(deps, input.partnerId, input.date ?? today(ctx)),
  }

  /** İş kuralı 11: açık bakiye + risk sayılan müşteri çek ve senetleri. */
  const exposure: QueryHandlerRegistration<{ partnerId: string }, PartnerExposureDto> = {
    query: GetPartnerExposure,
    access: LEDGER_READ,
    validate(input) {
      const r = new InputReader(input)
      const partnerId = r.text('partnerId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { partnerId }
    },
    async handle(input, ctx) {
      const b = await partnerBalance(deps, input.partnerId, '9999-12-31')
      const cheques = await instrumentRisk(deps, input.partnerId, today(ctx))
      return {
        partnerId: input.partnerId,
        openBalance: b.balance,
        cheques: cheques.toDecimalString(),
        total: money(b.balance).add(cheques).toDecimalString(),
      }
    },
  }
  const summary: QueryHandlerRegistration<{ partnerId: string }, PartnerBalanceSummaryDto> = {
    query: GetPartnerBalanceSummary,
    access: BALANCE_READ,
    validate(input) {
      const r = new InputReader(input)
      const partnerId = r.text('partnerId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { partnerId }
    },
    async handle(input, ctx) {
      const day = today(ctx)
      const [all, due, cheques] = await Promise.all([
        partnerBalance(deps, input.partnerId, '9999-12-31'),
        partnerBalance(deps, input.partnerId, day),
        instrumentRisk(deps, input.partnerId, day),
      ])
      return { partnerId: input.partnerId, exposure: money(all.balance).add(cheques).toDecimalString(), overdue: due.overdue }
    },
  }

  const list: QueryHandlerRegistration<Record<string, never>, PartnerBalanceRowDto[]> = {
    query: ListPartnerBalances,
    access: LEDGER_READ,
    async handle(_input, ctx) {
      const [entries, names] = await Promise.all([deps.t.ledger.find({}), partnerNames(deps)])
      const date = today(ctx)
      const slices = Map.groupBy(await openSlicesAt(deps, entries, date), (s) => s.entry.partner_id)
      const groups = new Map<string, LedgerRow[]>()
      for (const e of entries) groups.set(e.partner_id, [...(groups.get(e.partner_id) ?? []), e])
      return [...groups.entries()]
        .map(([partnerId, rows]) => {
          const debit = rows.reduce((s, e) => s.add(money(e.debit)), zero())
          const credit = rows.reduce((s, e) => s.add(money(e.credit)), zero())
          return {
            partnerId,
            partnerCode: names.get(partnerId)?.code ?? '',
            partnerName: names.get(partnerId)?.name ?? '',
            debit: debit.toDecimalString(),
            credit: credit.toDecimalString(),
            balance: debit.subtract(credit).toDecimalString(),
            overdue: overdueOf(slices.get(partnerId) ?? [], date).toDecimalString(),
            lastDate: rows.reduce((m, e) => (e.date > m ? e.date : m), ''),
          }
        })
        .sort((a, b) => a.partnerName.localeCompare(b.partnerName, 'tr'))
    },
  }

  const statement: QueryHandlerRegistration<
    { partnerId: string; from?: string; to?: string; currencyCode?: string },
    PartnerStatementDto
  > = {
    query: GetPartnerStatement,
    access: LEDGER_READ,
    validate(input) {
      const r = new InputReader(input)
      const partnerId = r.text('partnerId', { required: true, pattern: ID }) ?? ''
      const from = r.text('from', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
      const to = r.text('to', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
      const currencyCode = r.text('currencyCode', { pattern: /^[A-Z]{3}$/ })
      r.done()
      return {
        partnerId,
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(currencyCode ? { currencyCode } : {}),
      }
    },
    async handle(input, ctx) {
      const from = input.from ?? '0000-01-01'
      const to = input.to ?? today(ctx)
      const [rows, names] = await Promise.all([
        deps.t.ledger.find(
          { partner_id: input.partnerId },
          {
            orderBy: [
              ['date', 'asc'],
              ['created_at', 'asc'],
            ],
          }
        ),
        partnerNames(deps),
      ])
      // Para birimi seçilirse yalnızca o para birimindeki hareketler, kendi tutarlarıyla.
      const cur = input.currencyCode
      const shown = cur ? rows.filter((e) => e.currency_code === cur) : rows
      const sums = periodOf(shown, from, to, cur)
      let running = sums.opening
      const entries = shown
        .filter((e) => e.date >= from && e.date <= to)
        .map((e) => {
          const { debit, credit } = sidesOf(e, cur)
          running = running.add(debit).subtract(credit)
          return {
            id: e.id,
            date: e.date,
            dueDate: e.due_date,
            docType: e.doc_type,
            docId: e.doc_id,
            docNo: e.doc_no,
            description: e.description,
            debit: debit.toDecimalString(),
            credit: credit.toDecimalString(),
            currencyCode: e.currency_code,
            amountCurrency: e.amount_currency,
            rate: e.rate,
            balance: running.toDecimalString(),
          }
        })
      const currencies = [...new Set(rows.filter((e) => e.date <= to).map((e) => e.currency_code))].sort()
      return {
        partnerId: input.partnerId,
        partnerCode: names.get(input.partnerId)?.code ?? '',
        partnerName: names.get(input.partnerId)?.name ?? '',
        from: input.from ?? '',
        to,
        currencyCode: cur ?? LOCAL_CURRENCY,
        opening: sums.opening.toDecimalString(),
        closing: sums.closing.toDecimalString(),
        debitTotal: sums.debit.toDecimalString(),
        creditTotal: sums.credit.toDecimalString(),
        currencies: currencies.map((code) => {
          const own = rows.filter((e) => e.currency_code === code)
          const c = periodOf(own, from, to, code)
          return {
            currencyCode: code,
            opening: c.opening.toDecimalString(),
            debit: c.debit.toDecimalString(),
            credit: c.credit.toDecimalString(),
            closing: c.closing.toDecimalString(),
          }
        }),
        entries,
      }
    },
  }

  return [balance, exposure, summary, list, statement]
}
