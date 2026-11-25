import db from '@adonisjs/lucid/services/db'
import AccountAccount from '../models/account_account.ts'
import { DEFAULT_CHART_OF_ACCOUNTS } from '../constants.ts'

export interface TrialBalanceItem {
  id: number
  code: string
  name: string
  type: string
  totalDebit: number
  totalCredit: number
  balanceDebit: number
  balanceCredit: number
}

export interface TrialBalanceReport {
  items: TrialBalanceItem[]
  totalDebitSum: number
  totalCreditSum: number
  balanceDebitSum: number
  balanceCreditSum: number
  isBalanced: boolean
}

export interface FinancialStatementReport {
  assets: Array<{ code: string; name: string; amount: number }>
  totalAssets: number
  liabilities: Array<{ code: string; name: string; amount: number }>
  totalLiabilities: number
  equity: Array<{ code: string; name: string; amount: number }>
  totalEquity: number
  netProfitLoss: number
  totalLiabilitiesAndEquity: number
  isBalanced: boolean
}

export interface IncomeStatementReport {
  grossSales: number
  costOfSales: number
  grossProfit: number
  operatingExpenses: number
  netProfit: number
  revenueItems: Array<{ code: string; name: string; amount: number }>
  expenseItems: Array<{ code: string; name: string; amount: number }>
}

/**
 * Dedicated financial reporting service (Trial Balance, Balance Sheet, Income Statement).
 * Extracted from GeneralLedgerService to enforce Single Responsibility Principle.
 */
export class FinancialReportService {
  async ensureDefaultAccounts(): Promise<void> {
    for (const acc of DEFAULT_CHART_OF_ACCOUNTS) {
      const exists = await AccountAccount.findBy('code', acc.code)
      if (!exists) {
        await AccountAccount.create({
          code: acc.code,
          name: acc.name,
          type: acc.type,
          currency: 'TRY',
          reconcile: acc.reconcile,
          isActive: true,
        })
      }
    }
  }

  /**
   * Compute Trial Balance (optionally scoped to a specific companyId).
   */
  async getTrialBalance(companyId?: number | null): Promise<TrialBalanceReport> {
    await this.ensureDefaultAccounts()
    const accounts = await AccountAccount.query().where('is_active', true).orderBy('code', 'asc')

    const result = companyId
      ? await db.rawQuery(
          `
          SELECT
            i.account_id,
            COALESCE(SUM(i.debit), 0) AS total_debit,
            COALESCE(SUM(i.credit), 0) AS total_credit
          FROM account_journal_items i
          INNER JOIN account_journal_entries e ON e.id = i.entry_id
          WHERE e.company_id = ?
          GROUP BY i.account_id
        `,
          [companyId]
        )
      : await db.rawQuery(`
          SELECT
            account_id,
            COALESCE(SUM(debit), 0) AS total_debit,
            COALESCE(SUM(credit), 0) AS total_credit
          FROM account_journal_items
          GROUP BY account_id
        `)

    const rows = (Array.isArray(result) ? result : result.rows || []) as Array<{
      account_id: number | string
      total_debit: number | string
      total_credit: number | string
    }>

    const map = new Map<number, { debit: number; credit: number }>()
    for (const r of rows) {
      map.set(Number(r.account_id), {
        debit: Number(r.total_debit) || 0,
        credit: Number(r.total_credit) || 0,
      })
    }

    const items: TrialBalanceItem[] = []
    let totalDebitSum = 0
    let totalCreditSum = 0
    let balanceDebitSum = 0
    let balanceCreditSum = 0

    for (const acc of accounts) {
      const stats = map.get(acc.id) || { debit: 0, credit: 0 }
      const diff = stats.debit - stats.credit

      const balanceDebit = diff > 0 ? diff : 0
      const balanceCredit = diff < 0 ? Math.abs(diff) : 0

      totalDebitSum += stats.debit
      totalCreditSum += stats.credit
      balanceDebitSum += balanceDebit
      balanceCreditSum += balanceCredit

      items.push({
        id: acc.id,
        code: acc.code,
        name: acc.name,
        type: acc.type,
        totalDebit: stats.debit,
        totalCredit: stats.credit,
        balanceDebit,
        balanceCredit,
      })
    }

    return {
      items,
      totalDebitSum,
      totalCreditSum,
      balanceDebitSum,
      balanceCreditSum,
      isBalanced: Math.abs(totalDebitSum - totalCreditSum) < 0.01,
    }
  }

  /**
   * Compute Balance Sheet (Assets vs Liabilities + Equity + Net Profit/Loss).
   */
  async getBalanceSheet(companyId?: number | null): Promise<FinancialStatementReport> {
    const trial = await this.getTrialBalance(companyId)

    const assets: Array<{ code: string; name: string; amount: number }> = []
    const liabilities: Array<{ code: string; name: string; amount: number }> = []
    const equity: Array<{ code: string; name: string; amount: number }> = []

    let totalAssets = 0
    let totalLiabilities = 0
    let totalEquity = 0

    for (const item of trial.items) {
      if (item.type === 'asset') {
        const net = item.totalDebit - item.totalCredit
        assets.push({ code: item.code, name: item.name, amount: net })
        totalAssets += net
      } else if (item.type === 'liability') {
        const net = item.totalCredit - item.totalDebit
        liabilities.push({ code: item.code, name: item.name, amount: net })
        totalLiabilities += net
      } else if (item.type === 'equity') {
        const net = item.totalCredit - item.totalDebit
        equity.push({ code: item.code, name: item.name, amount: net })
        totalEquity += net
      }
    }

    const income = await this.getIncomeStatement(companyId)
    const netProfitLoss = income.netProfit
    const totalLiabilitiesAndEquity = totalLiabilities + totalEquity + netProfitLoss
    const isBalanced = Math.abs(totalAssets - totalLiabilitiesAndEquity) < 0.01

    return {
      assets,
      totalAssets,
      liabilities,
      totalLiabilities,
      equity,
      totalEquity,
      netProfitLoss,
      totalLiabilitiesAndEquity,
      isBalanced,
    }
  }

  /**
   * Compute Income Statement (P&L).
   */
  async getIncomeStatement(companyId?: number | null): Promise<IncomeStatementReport> {
    const trial = await this.getTrialBalance(companyId)

    const revenueItems: Array<{ code: string; name: string; amount: number }> = []
    const expenseItems: Array<{ code: string; name: string; amount: number }> = []

    let grossSales = 0
    let costOfSales = 0
    let operatingExpenses = 0

    for (const item of trial.items) {
      if (item.type === 'income') {
        const net = item.totalCredit - item.totalDebit
        revenueItems.push({ code: item.code, name: item.name, amount: net })
        grossSales += net
      } else if (item.type === 'expense') {
        const net = item.totalDebit - item.totalCredit
        expenseItems.push({ code: item.code, name: item.name, amount: net })
        if (item.code.startsWith('62')) {
          costOfSales += net
        } else {
          operatingExpenses += net
        }
      }
    }

    const grossProfit = grossSales - costOfSales
    const netProfit = grossProfit - operatingExpenses

    return {
      grossSales,
      costOfSales,
      grossProfit,
      operatingExpenses,
      netProfit,
      revenueItems,
      expenseItems,
    }
  }
}

export const financialReportService = new FinancialReportService()
export default financialReportService
