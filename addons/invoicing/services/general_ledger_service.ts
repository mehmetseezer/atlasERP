import db from '@adonisjs/lucid/services/db'
import AccountAccount from '../models/account_account.ts'
import AccountJournalEntry from '../models/account_journal_entry.ts'
import AccountJournalItem from '../models/account_journal_item.ts'
import Invoice from '../models/invoice.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import audit from '../../../app/core/audit/audit_service.ts'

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

export class GeneralLedgerService {
  /**
   * 🔢 Sıralı Yevmiye Fiş No Üretir (Örn: YEV-2026-0001)
   */
  async generateJournalReference(year = new Date().getFullYear()): Promise<string> {
    return generateSequence(AccountJournalEntry, { prefix: 'YEV', year, padding: 4, column: 'name' })
  }

  /**
   * 📊 Resmi Mizan Raporu Hesaplama (Trial Balance)
   */
  async getTrialBalance(): Promise<TrialBalanceReport> {
    const accounts = await AccountAccount.query().where('is_active', true).orderBy('code', 'asc')

    const result = await db.rawQuery(`
      SELECT 
        account_id,
        COALESCE(SUM(debit), 0) AS total_debit,
        COALESCE(SUM(credit), 0) AS total_credit
      FROM account_journal_items
      GROUP BY account_id
    `)

    const rows = (Array.isArray(result) ? result : (result.rows || [])) as Array<{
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
   * 📑 Bilanço Raporu Hesaplama (Balance Sheet / Aktif vs Pasif)
   */
  async getBalanceSheet(): Promise<FinancialStatementReport> {
    const trial = await this.getTrialBalance()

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

    // Gelir & Gider farkı (Net Dönem Karı/Zararı)
    const income = await this.getIncomeStatement()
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
   * 📈 Gelir Tablosu Raporu Hesaplama (Income Statement / P&L)
   */
  async getIncomeStatement(): Promise<IncomeStatementReport> {
    const trial = await this.getTrialBalance()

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

  /**
   * ⚡ Fatura Kesildiğinde Otomatik Çift Taraflı Yevmiye Fişi Oluşturma (Auto Journal Post)
   */
  async createJournalFromInvoice(invoiceId: number): Promise<AccountJournalEntry | null> {
    const invoice = await Invoice.query().where('id', invoiceId).preload('contact').first()
    if (!invoice) return null

    const ref = await this.generateJournalReference()
    const isCustomer = invoice.type === 'out_invoice'

    // Gerekli hesapları bul
    const accReceivable = await AccountAccount.findBy('code', '120') // Alıcılar
    const accPayable = await AccountAccount.findBy('code', '320') // Satıcılar
    const accSales = await AccountAccount.findBy('code', '600') // Yurtiçi Satışlar
    const accExpense = await AccountAccount.findBy('code', '770') // Genel Yönetim Gideri
    const accVatOut = await AccountAccount.findBy('code', '391') // Hesaplanan KDV
    const accVatIn = await AccountAccount.findBy('code', '191') // İndirilecek KDV

    if (!accReceivable || !accPayable || !accSales || !accVatOut) {
      return null
    }

    const entry = await AccountJournalEntry.create({
      name: ref,
      date: invoice.invoiceDate,
      journalType: isCustomer ? 'sale' : 'purchase',
      ref: invoice.ref,
      notes: `${invoice.ref} numaralı ${isCustomer ? 'müşteri satış faturası' : 'tedarikçi alış faturası'} yevmiye kaydı.`,
      status: 'posted',
    })

    const totalAmount = Number(invoice.totalAmount) || 0
    const untaxedAmount = Number(invoice.untaxedAmount) || 0
    const taxAmount = Number(invoice.taxAmount) || 0

    if (isCustomer) {
      // 1. Borç (Debit): 120 Alıcılar (Toplam Fatura Tutarı)
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: accReceivable.id,
        contactId: invoice.contactId,
        name: `${invoice.contact ? invoice.contact.name : 'Müşteri'} - Fatura Tahakkuku`,
        debit: totalAmount,
        credit: 0,
      })

      // 2. Alacak (Credit): 600 Yurtiçi Satışlar (Matrah)
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: accSales.id,
        contactId: invoice.contactId,
        name: 'Yurtiçi Satış Hasılatı',
        debit: 0,
        credit: untaxedAmount,
      })

      // 3. Alacak (Credit): 391 Hesaplanan KDV
      if (taxAmount > 0) {
        await AccountJournalItem.create({
          entryId: entry.id,
          accountId: accVatOut.id,
          contactId: invoice.contactId,
          name: 'Hesaplanan KDV Tahakkuku',
          debit: 0,
          credit: taxAmount,
        })
      }
    } else {
      // Tedarikçi Faturası:
      // 1. Borç (Debit): 770/153 Gider/Mal (Matrah)
      if (accExpense) {
        await AccountJournalItem.create({
          entryId: entry.id,
          accountId: accExpense.id,
          contactId: invoice.contactId,
          name: 'Tedarikçi Mal / Hizmet Alımı',
          debit: untaxedAmount,
          credit: 0,
        })
      }

      // 2. Borç (Debit): 191 İndirilecek KDV
      if (taxAmount > 0 && accVatIn) {
        await AccountJournalItem.create({
          entryId: entry.id,
          accountId: accVatIn.id,
          contactId: invoice.contactId,
          name: 'İndirilecek KDV',
          debit: taxAmount,
          credit: 0,
        })
      }

      // 3. Alacak (Credit): 320 Satıcılar
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: accPayable.id,
        contactId: invoice.contactId,
        name: `${invoice.contact ? invoice.contact.name : 'Tedarikçi'} - Borç Tahakkuku`,
        debit: 0,
        credit: totalAmount,
      })
    }

    await audit.log({
      module: 'invoicing',
      action: 'Yevmiye Fişi Kesildi',
      summary: `"${invoice.ref}" faturası için [${entry.name}] yevmiye kaydı oluşturuldu.`,
      entityType: 'account_journal_entry',
      entityId: entry.id,
    })

    return entry
  }

  /**
   * ⚡ Tahsilat / Ödeme Yapıldığında Çift Taraflı Yevmiye Fişi Oluşturma (Auto Cash/Bank Journal)
   */
  async createJournalFromPayment(paymentId: number): Promise<AccountJournalEntry | null> {
    const InvoicePayment = (await import('../models/invoice_payment.ts')).default
    const payment = await InvoicePayment.query()
      .where('id', paymentId)
      .preload('invoice', (iq) => iq.preload('contact'))
      .first()

    if (!payment || !payment.invoice) return null

    const invoice = payment.invoice
    const isCustomer = invoice.type === 'out_invoice'
    const isCash = payment.paymentMethod === 'cash'
    const ref = await this.generateJournalReference()

    const accBank = await AccountAccount.findBy('code', '102') // Bankalar
    const accCash = await AccountAccount.findBy('code', '100') // Kasa
    const accReceivable = await AccountAccount.findBy('code', '120') // Alıcılar
    const accPayable = await AccountAccount.findBy('code', '320') // Satıcılar

    const liquidityAcc = isCash ? (accCash || accBank) : (accBank || accCash)

    if (!liquidityAcc || !accReceivable || !accPayable) {
      return null
    }

    const entry = await AccountJournalEntry.create({
      name: ref,
      date: payment.paymentDate,
      journalType: isCash ? 'cash' : 'bank',
      ref: payment.reference || invoice.ref,
      notes: `${invoice.ref} faturası için ${isCustomer ? 'müşteri tahsilatı' : 'tedarikçi ödemesi'}.`,
      status: 'posted',
    })

    const amount = Number(payment.amount) || 0

    if (isCustomer) {
      // 1. Borç (Debit): 102 Banka / 100 Kasa (Giren Para)
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: liquidityAcc.id,
        contactId: invoice.contactId,
        name: `Tahsilat - ${liquidityAcc.name}`,
        debit: amount,
        credit: 0,
      })

      // 2. Alacak (Credit): 120 Alıcılar (Müşteri Alacağı Kapandı)
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: accReceivable.id,
        contactId: invoice.contactId,
        name: `${invoice.contact ? invoice.contact.name : 'Müşteri'} - Tahsilat Mahsubu`,
        debit: 0,
        credit: amount,
      })
    } else {
      // Tedarikçiye Ödeme:
      // 1. Borç (Debit): 320 Satıcılar (Borç Kapandı)
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: accPayable.id,
        contactId: invoice.contactId,
        name: `${invoice.contact ? invoice.contact.name : 'Tedarikçi'} - Ödeme Mahsubu`,
        debit: amount,
        credit: 0,
      })

      // 2. Alacak (Credit): 102 Banka / 100 Kasa (Çıkan Para)
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: liquidityAcc.id,
        contactId: invoice.contactId,
        name: `Ödeme Çıkışı - ${liquidityAcc.name}`,
        debit: 0,
        credit: amount,
      })
    }

    await audit.log({
      module: 'invoicing',
      action: 'Kasa/Banka Yevmiye Fişi Kesildi',
      summary: `"${invoice.ref}" faturası için [${entry.name}] tahsilat/ödeme kaydı oluşturuldu.`,
      entityType: 'account_journal_entry',
      entityId: entry.id,
    })

    return entry
  }

  /**
   * 🔄 Mevcut Onaylı Faturalar İçin Eksik Yevmiye Fişlerini Senkronize Et
   */
  async syncMissingInvoiceJournals(): Promise<number> {
    const postedInvoices = await Invoice.query()
      .where('status', '!=', 'cancelled')
      .where('status', '!=', 'draft')

    let count = 0
    for (const inv of postedInvoices) {
      const exists = await AccountJournalEntry.query().where('ref', inv.ref).first()
      if (!exists) {
        await this.createJournalFromInvoice(inv.id)
        count++
      }
    }

    return count
  }
}

export default new GeneralLedgerService()
