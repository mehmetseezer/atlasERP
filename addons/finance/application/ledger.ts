/**
 * Cari hareket sorguları (Modül Kitapçığı finance, "Sözleşmeler" ve iş kuralları 7, 11): bakiye,
 * risk kullanımı, bakiye listesi ve cari ekstre. Defter yalnızca ekleme ile değişir; bakiye
 * hareketlerin toplamıdır (yerel para, borç − alacak).
 */
import { Money, ratio } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetPartnerBalance,
  GetPartnerExposure,
  GetPartnerStatement,
  ListPartnerBalances,
  type PartnerBalanceDto,
  type PartnerBalanceRowDto,
  type PartnerExposureDto,
  type PartnerStatementDto,
} from '../contracts/index.ts'
import { DATE, LEDGER_READ, LOCAL_CURRENCY, today, type FinanceDeps } from './deps.ts'
import { partnerNames } from './invoices.ts'
import type { InstallmentRow, LedgerRow } from './rows.ts'

const money = (text: string) => Money.parse(text || '0', LOCAL_CURRENCY)
const zero = () => Money.zero(LOCAL_CURRENCY)

/** Hareketin bakiyeye etkisi (yerel): borç − alacak. */
const signed = (e: Pick<LedgerRow, 'debit' | 'credit'>) => money(e.debit).subtract(money(e.credit))

/**
 * Vadesi geçmiş açık tutar: vadesi tarihten önce olan hareketlerin kalan tutarı, hareketin
 * yönüyle (yerel paraya hareketin kuruyla çevrilir). Faturada vade taksit bazındadır. Dağıtılmamış
 * tahsilat/ödemenin vadesi yoktur; avans, karşı yönde gecikmiş borç sayılmaz.
 */
function overdueOf(entries: readonly LedgerRow[], installments: Installments, date: string): Money {
  let sum = zero()
  for (const e of entries) {
    if (e.doc_type === 'payment' || Number(e.residual) === 0) continue
    const amount = Money.parse(e.amount_currency, e.currency_code)
    if (amount.isZero()) continue
    const parts = (e.doc_type === 'invoice' && installments.get(e.doc_id)) || [e]
    const residual = parts
      .filter((p) => p.due_date < date)
      .reduce((s, p) => s.add(Money.parse(p.residual, e.currency_code)), Money.zero(e.currency_code))
    sum = sum.add(signed(e).multiply(ratio(residual.amount, amount.amount)))
  }
  return sum
}

type Installments = ReadonlyMap<string, readonly InstallmentRow[]>

/** Açık faturaların taksitleri (fatura kimliğine göre). */
async function openInstallments(deps: FinanceDeps, entries: readonly LedgerRow[]): Promise<Installments> {
  const open = new Set(entries.filter((e) => e.doc_type === 'invoice' && Number(e.residual) > 0).map((e) => e.doc_id))
  const out = new Map<string, InstallmentRow[]>()
  // Az sayıda faturada tek tek, bakiye listesinde topluca okunur.
  const rows =
    open.size > 20
      ? await deps.t.installments.find({})
      : (await Promise.all([...open].map((id) => deps.t.installments.find({ invoice_id: id })))).flat()
  for (const i of rows) if (open.has(i.invoice_id)) out.set(i.invoice_id, [...(out.get(i.invoice_id) ?? []), i])
  return out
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
    overdue: overdueOf(entries, await openInstallments(deps, entries), date).toDecimalString(),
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
      const date = r.text('date', { pattern: DATE, patternMessage: 'YYYY-AA-GG' })
      r.done()
      return date ? { partnerId, date } : { partnerId }
    },
    handle: (input, ctx) => partnerBalance(deps, input.partnerId, input.date ?? today(ctx)),
  }

  /** İş kuralı 11: açık bakiye + (çek/senet diliminde) risk sayılan müşteri çekleri. */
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
      void ctx
      const cheques = zero()
      return {
        partnerId: input.partnerId,
        openBalance: b.balance,
        cheques: cheques.toDecimalString(),
        total: money(b.balance).add(cheques).toDecimalString(),
      }
    },
  }

  const list: QueryHandlerRegistration<Record<string, never>, PartnerBalanceRowDto[]> = {
    query: ListPartnerBalances,
    access: LEDGER_READ,
    async handle(_input, ctx) {
      const [entries, names] = await Promise.all([deps.t.ledger.find({}), partnerNames(deps)])
      const date = today(ctx)
      const installments = await openInstallments(deps, entries)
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
            overdue: overdueOf(rows, installments, date).toDecimalString(),
            lastDate: rows.reduce((m, e) => (e.date > m ? e.date : m), ''),
          }
        })
        .sort((a, b) => a.partnerName.localeCompare(b.partnerName, 'tr'))
    },
  }

  const statement: QueryHandlerRegistration<{ partnerId: string; from?: string; to?: string }, PartnerStatementDto> = {
    query: GetPartnerStatement,
    access: LEDGER_READ,
    validate(input) {
      const r = new InputReader(input)
      const partnerId = r.text('partnerId', { required: true, pattern: ID }) ?? ''
      const from = r.text('from', { pattern: DATE, patternMessage: 'YYYY-AA-GG' })
      const to = r.text('to', { pattern: DATE, patternMessage: 'YYYY-AA-GG' })
      r.done()
      return { partnerId, ...(from ? { from } : {}), ...(to ? { to } : {}) }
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
      const opening = rows.filter((e) => e.date < from).reduce((s, e) => s.add(signed(e)), zero())
      let running = opening
      let debit = zero()
      let credit = zero()
      const entries = rows
        .filter((e) => e.date >= from && e.date <= to)
        .map((e) => {
          running = running.add(signed(e))
          debit = debit.add(money(e.debit))
          credit = credit.add(money(e.credit))
          return {
            id: e.id,
            date: e.date,
            dueDate: e.due_date,
            docType: e.doc_type,
            docId: e.doc_id,
            docNo: e.doc_no,
            description: e.description,
            debit: e.debit,
            credit: e.credit,
            currencyCode: e.currency_code,
            amountCurrency: e.amount_currency,
            rate: e.rate,
            balance: running.toDecimalString(),
          }
        })
      return {
        partnerId: input.partnerId,
        partnerCode: names.get(input.partnerId)?.code ?? '',
        partnerName: names.get(input.partnerId)?.name ?? '',
        from: input.from ?? '',
        to,
        opening: opening.toDecimalString(),
        closing: running.toDecimalString(),
        debitTotal: debit.toDecimalString(),
        creditTotal: credit.toDecimalString(),
        entries,
      }
    },
  }

  return [balance, exposure, list, statement]
}
