import db from '@adonisjs/lucid/services/db'
import AccountAccount from '../models/account_account.ts'
import AccountJournalEntry from '../models/account_journal_entry.ts'
import AccountJournalItem from '../models/account_journal_item.ts'
import Invoice from '../models/invoice.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { roundMoney } from '../../../app/utils/money.ts'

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
   * 🛡️ Tekdüzen Hesap Planı Standart Hesaplarının Varlığını Garanti Eder
   */
  async ensureDefaultAccounts(): Promise<void> {
    const defaultAccounts: Array<{
      code: string
      name: string
      type: 'asset' | 'liability' | 'equity' | 'income' | 'expense'
      reconcile: boolean
    }> = [
      { code: '100', name: 'Kasa Hesabı (Nakit TL)', type: 'asset', reconcile: true },
      { code: '102', name: 'Bankalar Hesabı (Vadesiz TL)', type: 'asset', reconcile: true },
      { code: '108', name: 'Diğer Hazır Değerler (POS Kart Alacakları)', type: 'asset', reconcile: true },
      { code: '120', name: 'Alıcılar (Müşteri Ticari Alacakları)', type: 'asset', reconcile: true },
      { code: '150', name: 'İlk Madde ve Malzeme Deposu', type: 'asset', reconcile: true },
      { code: '153', name: 'Ticari Mallar Depo Envanteri', type: 'asset', reconcile: true },
      { code: '191', name: 'İndirilecek KDV Hesabı (%20)', type: 'asset', reconcile: true },
      { code: '320', name: 'Satıcılar (Tedarikçi Ticari Borçları)', type: 'liability', reconcile: true },
      { code: '335', name: 'Personele Borçlar (Maaş & Masraf)', type: 'liability', reconcile: true },
      { code: '360', name: 'Ödenecek Vergi ve Fonlar (Stopaj/Damga)', type: 'liability', reconcile: true },
      { code: '361', name: 'Ödenecek Sosyal Güvenlik Kesintileri (SGK)', type: 'liability', reconcile: true },
      { code: '391', name: 'Hesaplanan KDV Hesabı (%20)', type: 'liability', reconcile: true },
      { code: '500', name: 'Ödenmiş Kuruluş Sermayesi', type: 'equity', reconcile: false },
      { code: '600', name: 'Yurtiçi Satışlar Hasılatı', type: 'income', reconcile: false },
      { code: '601', name: 'Yurtdışı Satışlar Hasılatı', type: 'income', reconcile: false },
      { code: '621', name: 'Satılan Ticari Mallar Maliyeti (STMM)', type: 'expense', reconcile: false },
      { code: '646', name: 'Kambiyo Kârları (Döviz Gelirleri)', type: 'income', reconcile: false },
      { code: '656', name: 'Kambiyo Zararları (Döviz Giderleri)', type: 'expense', reconcile: false },
      { code: '679', name: 'Diğer Olağandışı Gelir ve Kârlar (Kasa Fazlası)', type: 'income', reconcile: false },
      { code: '689', name: 'Diğer Olağandışı Gider ve Zararlar (Kasa Noksanı)', type: 'expense', reconcile: false },
      { code: '770', name: 'Genel Yönetim & İşletme Giderleri', type: 'expense', reconcile: false },
    ]

    for (const acc of defaultAccounts) {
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
   * 📊 Resmi Mizan Raporu Hesaplama (Trial Balance)
   */
  async getTrialBalance(): Promise<TrialBalanceReport> {
    await this.ensureDefaultAccounts()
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
   * ⚡ Fatura Kesildiğinde Otomatik Çift Taraflı Yevmiye Fişi Oluşturma (Auto Journal Post + COGS)
   */
  async createJournalFromInvoice(invoiceId: number): Promise<AccountJournalEntry | null> {
    await this.ensureDefaultAccounts()
    const invoice = await Invoice.query()
      .where('id', invoiceId)
      .preload('contact')
      .preload('lines')
      .first()

    if (!invoice) return null

    const ref = await this.generateJournalReference()
    const isCustomer = invoice.type === 'out_invoice'

    // Gerekli hesapları bul
    const accReceivable = await AccountAccount.findBy('code', '120') // Alıcılar
    const accPayable = await AccountAccount.findBy('code', '320') // Satıcılar
    const accSales = await AccountAccount.findBy('code', '600') // Yurtiçi Satışlar
    const accInventory = await AccountAccount.findBy('code', '153') // Ticari Mallar
    const accCogs = await AccountAccount.findBy('code', '621') // Satılan Ticari Mallar Maliyeti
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
        currencyId: invoice.currencyId || null,
        amountCurrency: invoice.currencyId ? (Number(invoice.amountTotalCurrency) || totalAmount) : null,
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

      // 4. 📦 Stok Değerleme & Satılan Malın Maliyeti (COGS: 153 -> 621)
      if (accCogs && accInventory && invoice.lines && invoice.lines.length) {
        const ProductTemplate = (await import('../../product/models/product_template.ts')).default
        let totalCogs = 0

        for (const line of invoice.lines) {
          if (line.productId) {
            const prd = await ProductTemplate.find(line.productId)
            if (prd && prd.type === 'storable' && Number(prd.cost || 0) > 0) {
              totalCogs += roundMoney(Number(line.qty) * Number(prd.cost))
            }
          }
        }

        if (totalCogs > 0) {
          // Borç: 621 Satılan Ticari Mallar Maliyeti
          await AccountJournalItem.create({
            entryId: entry.id,
            accountId: accCogs.id,
            contactId: invoice.contactId,
            name: `${invoice.ref} Satılan Malın Maliyeti (COGS)`,
            debit: totalCogs,
            credit: 0,
          })

          // Alacak: 153 Ticari Mallar Depo Çıkışı
          await AccountJournalItem.create({
            entryId: entry.id,
            accountId: accInventory.id,
            contactId: invoice.contactId,
            name: `${invoice.ref} Depo Stok Çıkış Değerlemesi`,
            debit: 0,
            credit: totalCogs,
          })
        }
      }
    } else {
      // Tedarikçi Faturası:
      // 1. Borç (Debit): 153/770 Depo Malı veya Gider (Matrah)
      const targetDebitAcc = accInventory || accExpense
      if (targetDebitAcc) {
        await AccountJournalItem.create({
          entryId: entry.id,
          accountId: targetDebitAcc.id,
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
        currencyId: invoice.currencyId || null,
        amountCurrency: invoice.currencyId ? -(Number(invoice.amountTotalCurrency) || totalAmount) : null,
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
   * Odoo Standardı Çoklu Para Birimi & Otomatik Kur Farkı (646 Kambiyo Kârı / 656 Kambiyo Zararı) Uzlaştırma Motoru
   */
  async createJournalFromPayment(paymentId: number): Promise<AccountJournalEntry | null> {
    await this.ensureDefaultAccounts()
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
    const accFxGain = await AccountAccount.findBy('code', '646') // 646 Kambiyo Kârları
    const accFxLoss = await AccountAccount.findBy('code', '656') // 656 Kambiyo Zararları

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

    // Kur Farkı (FX) Hesaplama Mantığı
    const isForeignCurrency = Boolean(invoice.currencyId && payment.currencyId)
    const invRate = Number(invoice.currencyRate) || 1.0
    const payRate = Number(payment.currencyRate) || invRate
    const amountCurr = Number(payment.amountCurrency) || 0

    let hasFxDiff = false
    let fxAmount = 0
    let bookAmountTry = Number(payment.amount) || 0
    let actualAmountTry = Number(payment.amount) || 0

    if (isForeignCurrency && amountCurr > 0 && Math.abs(payRate - invRate) > 0.000001) {
      hasFxDiff = true
      bookAmountTry = roundMoney(amountCurr * invRate)
      actualAmountTry = roundMoney(amountCurr * payRate)
      fxAmount = roundMoney(actualAmountTry - bookAmountTry) // (+) Değer Kâr, (-) Değer Zarar

      // Ödeme modeline de hesaplanan net kur farkını ve yevmiye ID'sini işle
      payment.fxAmount = isCustomer ? fxAmount : -fxAmount
      payment.journalEntryId = entry.id
      await payment.save()
    } else {
      payment.journalEntryId = entry.id
      await payment.save()
    }

    if (isCustomer) {
      // ══════════════════════════════════════════════════════════════════════════
      // MÜŞTERİ FATURASI TAHSİLATI (out_invoice)
      // ══════════════════════════════════════════════════════════════════════════
      // 1. Borç (Debit): 102 Banka / 100 Kasa (Fiili Giren TL)
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: liquidityAcc.id,
        contactId: invoice.contactId,
        name: `Tahsilat - ${liquidityAcc.name}`,
        debit: actualAmountTry,
        credit: 0,
        currencyId: payment.currencyId || null,
        amountCurrency: amountCurr > 0 ? amountCurr : null,
      })

      // 2. Alacak (Credit): 120 Alıcılar (Defterdeki Müşteri Alacağı Kapandı)
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: accReceivable.id,
        contactId: invoice.contactId,
        name: `${invoice.contact ? invoice.contact.name : 'Müşteri'} - Tahsilat Mahsubu`,
        debit: 0,
        credit: bookAmountTry,
        currencyId: payment.currencyId || null,
        amountCurrency: amountCurr > 0 ? -amountCurr : null,
      })

      // 3. Kur Farkı Yevmiye Kalemi (646 Kâr veya 656 Zarar)
      if (hasFxDiff && fxAmount !== 0) {
        if (fxAmount > 0 && accFxGain) {
          // Kur Arttı -> Alacak: 646 Kambiyo Kârları
          await AccountJournalItem.create({
            entryId: entry.id,
            accountId: accFxGain.id,
            contactId: invoice.contactId,
            name: `${invoice.ref} Tahsilat Kur Farkı Kârı (Kur: ${invRate.toFixed(4)} ➔ ${payRate.toFixed(4)})`,
            debit: 0,
            credit: fxAmount,
          })
        } else if (fxAmount < 0 && accFxLoss) {
          // Kur Düştü -> Borç: 656 Kambiyo Zararları
          await AccountJournalItem.create({
            entryId: entry.id,
            accountId: accFxLoss.id,
            contactId: invoice.contactId,
            name: `${invoice.ref} Tahsilat Kur Farkı Zararı (Kur: ${invRate.toFixed(4)} ➔ ${payRate.toFixed(4)})`,
            debit: Math.abs(fxAmount),
            credit: 0,
          })
        }
      }
    } else {
      // ══════════════════════════════════════════════════════════════════════════
      // TEDARİKÇİ FATURASI ÖDEMESİ (in_invoice)
      // ══════════════════════════════════════════════════════════════════════════
      // 1. Borç (Debit): 320 Satıcılar (Defterdeki Borç Kapandı)
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: accPayable.id,
        contactId: invoice.contactId,
        name: `${invoice.contact ? invoice.contact.name : 'Tedarikçi'} - Borç Kapatma`,
        debit: bookAmountTry,
        credit: 0,
        currencyId: payment.currencyId || null,
        amountCurrency: amountCurr > 0 ? amountCurr : null,
      })

      // 2. Alacak (Credit): 102 Banka / 100 Kasa (Bankadan Çıkan Fiili TL)
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: liquidityAcc.id,
        contactId: invoice.contactId,
        name: `Ödeme Çıkışı - ${liquidityAcc.name}`,
        debit: 0,
        credit: actualAmountTry,
        currencyId: payment.currencyId || null,
        amountCurrency: amountCurr > 0 ? -amountCurr : null,
      })

      // 3. Kur Farkı Yevmiye Kalemi (Tedarikçide Kur Yükselirse Zarar, Düşerse Kâr)
      if (hasFxDiff && fxAmount !== 0) {
        if (fxAmount > 0 && accFxLoss) {
          // Döviz yükseldi, daha çok TL ödedik -> Borç: 656 Kambiyo Zararları
          await AccountJournalItem.create({
            entryId: entry.id,
            accountId: accFxLoss.id,
            contactId: invoice.contactId,
            name: `${invoice.ref} Tedarikçi Ödeme Kur Farkı Zararı (Kur: ${invRate.toFixed(4)} ➔ ${payRate.toFixed(4)})`,
            debit: fxAmount,
            credit: 0,
          })
        } else if (fxAmount < 0 && accFxGain) {
          // Döviz düştü, daha az TL ödedik -> Alacak: 646 Kambiyo Kârları
          await AccountJournalItem.create({
            entryId: entry.id,
            accountId: accFxGain.id,
            contactId: invoice.contactId,
            name: `${invoice.ref} Tedarikçi Ödeme Kur Farkı Kârı (Kur: ${invRate.toFixed(4)} ➔ ${payRate.toFixed(4)})`,
            debit: 0,
            credit: Math.abs(fxAmount),
          })
        }
      }
    }

    await audit.log({
      module: 'invoicing',
      action: 'Kasa/Banka Yevmiye Fişi Kesildi',
      summary: `"${invoice.ref}" faturası için [${entry.name}] tahsilat/ödeme kaydı oluşturuldu.${hasFxDiff ? ` (Kur Farkı: ₺${fxAmount.toFixed(2)})` : ''}`,
      entityType: 'account_journal_entry',
      entityId: entry.id,
    })

    return entry
  }

  /**
   * ⚡ POS Oturumu Kapatıldığında (Z-Raporu) Otomatik Yevmiye Fişi Oluşturma (POS Auto Journal + COGS)
   */
  async createJournalFromPosSession(sessionId: number): Promise<AccountJournalEntry | null> {
    await this.ensureDefaultAccounts()
    const PosSession = (await import('../../pos/models/pos_session.ts')).default
    const ProductTemplate = (await import('../../product/models/product_template.ts')).default

    const posSession = await PosSession.query()
      .where('id', sessionId)
      .preload('orders', (oq) => oq.preload('lines'))
      .first()

    if (!posSession || !posSession.orders || posSession.orders.length === 0) {
      return null
    }

    // Daha önce bu oturum için fiş kesilmiş mi kontrol et
    const existing = await AccountJournalEntry.query().where('ref', posSession.name).first()
    if (existing) {
      return existing
    }

    const ref = await this.generateJournalReference()
    const today = new Date().toISOString().split('T')[0]

    let totalCash = 0
    let totalCard = 0
    let totalUntaxed = 0
    let totalTax = 0
    let totalCost = 0

    for (const order of posSession.orders) {
      if (order.paymentMethod === 'cash') {
        totalCash += Number(order.totalAmount || 0)
      } else {
        totalCard += Number(order.totalAmount || 0)
      }

      for (const line of order.lines) {
        const lineSubtotal = Number(line.subtotal || 0)
        const lineTax = Number(line.taxAmount || 0)
        totalTax += lineTax
        totalUntaxed += roundMoney(lineSubtotal - lineTax)

        if (line.productId) {
          const prd = await ProductTemplate.find(line.productId)
          if (prd && Number(prd.cost || 0) > 0) {
            totalCost += roundMoney(Number(line.qty || 1) * Number(prd.cost))
          }
        }
      }
    }

    const accCash = await AccountAccount.findBy('code', '100') // Kasa
    const accCard = await AccountAccount.findBy('code', '108') // POS Kredi Kartları
    const accSales = await AccountAccount.findBy('code', '600') // Yurtiçi Satışlar
    const accVatOut = await AccountAccount.findBy('code', '391') // Hesaplanan KDV
    const accCogs = await AccountAccount.findBy('code', '621') // Satılan Malın Maliyeti
    const accInventory = await AccountAccount.findBy('code', '153') // Ticari Mallar

    if (!accCash || !accCard || !accSales || !accVatOut) {
      return null
    }

    const entry = await AccountJournalEntry.create({
      name: ref,
      date: today,
      journalType: 'general',
      ref: posSession.name,
      notes: `[${posSession.name}] POS Kasa Gün Sonu Z-Raporu Satış & Maliyet Mahsubu.`,
      status: 'posted',
    })

    // 1. Borç (Debit): 100 Kasa (Nakit Tahsilat)
    if (totalCash > 0) {
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: accCash.id,
        name: `${posSession.name} Nakit Kasa Satış Tahsilatı`,
        debit: totalCash,
        credit: 0,
      })
    }

    // 2. Borç (Debit): 108 POS Kredi Kartları (Kart Tahsilat)
    if (totalCard > 0) {
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: accCard.id,
        name: `${posSession.name} Kredi Kartı POS Satış Tahsilatı`,
        debit: totalCard,
        credit: 0,
      })
    }

    // 3. Alacak (Credit): 600 Yurtiçi Satışlar (Net Hasılat)
    if (totalUntaxed > 0) {
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: accSales.id,
        name: `${posSession.name} Perakende Satış Hasılatı`,
        debit: 0,
        credit: totalUntaxed,
      })
    }

    // 4. Alacak (Credit): 391 Hesaplanan KDV
    if (totalTax > 0) {
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: accVatOut.id,
        name: `${posSession.name} Kasa Satış KDV Tahakkuku`,
        debit: 0,
        credit: totalTax,
      })
    }

    // 5. 📦 POS Satılan Malların Maliyeti (COGS: 153 -> 621)
    if (totalCost > 0 && accCogs && accInventory) {
      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: accCogs.id,
        name: `${posSession.name} POS Satılan Malın Maliyeti (COGS)`,
        debit: totalCost,
        credit: 0,
      })

      await AccountJournalItem.create({
        entryId: entry.id,
        accountId: accInventory.id,
        name: `${posSession.name} POS Depo Çıkış Değerlemesi`,
        debit: 0,
        credit: totalCost,
      })
    }

    // 6. 💰 Kasa Sayım Farkı Mahsubu (689 Kasa Noksanı / 679 Kasa Fazlası)
    const cashDiff = Number(posSession.cashDifference || 0)
    if (Math.abs(cashDiff) > 0.01) {
      if (cashDiff < 0) {
        // Kasa Noksanı: Borç 689, Alacak 100
        const accShortage = await AccountAccount.findBy('code', '689')
        if (accShortage) {
          await AccountJournalItem.create({
            entryId: entry.id,
            accountId: accShortage.id,
            name: `${posSession.name} Kasa Sayım Noksanı`,
            debit: Math.abs(cashDiff),
            credit: 0,
          })
          await AccountJournalItem.create({
            entryId: entry.id,
            accountId: accCash.id,
            name: `${posSession.name} Kasa Sayım Noksanı Düzeltmesi`,
            debit: 0,
            credit: Math.abs(cashDiff),
          })
        }
      } else {
        // Kasa Fazlası: Borç 100, Alacak 679
        const accSurplus = await AccountAccount.findBy('code', '679')
        if (accSurplus) {
          await AccountJournalItem.create({
            entryId: entry.id,
            accountId: accCash.id,
            name: `${posSession.name} Kasa Sayım Fazlası Girişi`,
            debit: cashDiff,
            credit: 0,
          })
          await AccountJournalItem.create({
            entryId: entry.id,
            accountId: accSurplus.id,
            name: `${posSession.name} Kasa Sayım Fazlası Gelir Kaydı`,
            debit: 0,
            credit: cashDiff,
          })
        }
      }
    }

    await audit.log({
      module: 'pos',
      action: 'POS Z-Raporu Muhasebeleşti',
      summary: `[${posSession.name}] Z-Raporu için [${entry.name}] yevmiye kaydı oluşturuldu.`,
      entityType: 'account_journal_entry',
      entityId: entry.id,
    })

    return entry
  }

  /**
   * 🔄 Mevcut Onaylı Faturalar İçin Eksik Yevmiye Fişlerini Senkronize Et
   */
  async syncMissingInvoiceJournals(): Promise<number> {
    await this.ensureDefaultAccounts()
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

  /**
   * ✍️ Manuel / Doğrudan Yevmiye Fişi Oluşturur
   */
  async createManualJournalEntry(data: {
    name?: string
    date: string
    journalType?: 'general' | 'sale' | 'purchase' | 'bank' | 'cash'
    ref?: string
    notes?: string
    items: Array<{
      accountId: number
      contactId?: number | null
      name: string
      debit: number
      credit: number
    }>
  }): Promise<AccountJournalEntry> {
    await this.ensureDefaultAccounts()
    const name = data.name || (await this.generateJournalReference())

    let entry = new AccountJournalEntry()
    await db.transaction(async (trx) => {
      entry = await AccountJournalEntry.create(
        {
          name,
          date: data.date,
          journalType: data.journalType || 'general',
          ref: data.ref || null,
          notes: data.notes || null,
          status: 'posted',
        },
        { client: trx }
      )

      for (const item of data.items) {
        if (item.debit > 0 || item.credit > 0) {
          await AccountJournalItem.create(
            {
              entryId: entry.id,
              accountId: item.accountId,
              contactId: item.contactId || null,
              name: item.name,
              debit: roundMoney(item.debit),
              credit: roundMoney(item.credit),
            },
            { client: trx }
          )
        }
      }
    })

    return entry
  }

  /**
   * 💼 Personel Bordrosundan Otomatik Çift Taraflı Yevmiye Fişi Oluşturma (Payroll Accounting)
   * Borç: 770 Personel Giderleri (Toplam Maliyet: Brüt Ücret + SGK İşveren Payı)
   * Alacak: 335 Personele Borçlar (Net Ücret)
   * Alacak: 360 Ödenecek Vergi ve Fonlar (Gelir Vergisi + Damga Vergisi)
   * Alacak: 361 Ödenecek SGK Kesintileri (İşçi + İşveren SGK & İşsizlik Payı)
   */
  async createJournalFromPayslip(payslipId: number): Promise<AccountJournalEntry | null> {
    const HrPayslip = (await import('../../hr/models/hr_payslip.ts')).default
    const payslip = await HrPayslip.query().where('id', payslipId).preload('employee').first()

    if (!payslip) {
      throw new Error('Bordro kaydı bulunamadı.')
    }

    await this.ensureDefaultAccounts()

    const acc770 = (await AccountAccount.findBy('code', '770')) || (await AccountAccount.findBy('code', '621'))
    const acc335 = (await AccountAccount.findBy('code', '335')) || (await AccountAccount.findBy('code', '320'))
    const acc360 = (await AccountAccount.findBy('code', '360')) || (await AccountAccount.findBy('code', '391'))
    const acc361 = (await AccountAccount.findBy('code', '361')) || (await AccountAccount.findBy('code', '391'))

    if (!acc770 || !acc335) {
      throw new Error('Personel muhasebe hesapları (770/335) tanımlı değil.')
    }

    const grossSalary = Number(payslip.grossSalary) || 0
    const netSalary = Number(payslip.netSalary) || 0
    const sgkWorker = Number(payslip.sgkWorker) || 0
    const unempWorker = Number(payslip.unemploymentWorker) || 0
    const incomeTax = Number(payslip.incomeTax) || 0
    const stampTax = Number(payslip.stampTax) || 0
    const sgkEmployer = Number(payslip.sgkEmployer) || 0
    const unempEmployer = Number(payslip.unemploymentEmployer) || 0

    const totalExpense = roundMoney(grossSalary + sgkEmployer + unempEmployer)
    const totalTax = roundMoney(incomeTax + stampTax)
    const totalSgk = roundMoney(sgkWorker + unempWorker + sgkEmployer + unempEmployer)

    const today = payslip.paymentDate || new Date().toISOString().split('T')[0]
    const empName = payslip.employee ? payslip.employee.name : `Personel #${payslip.employeeId}`

    const journalItems = [
      // 1. Borç: 770 Personel Giderleri
      {
        accountId: acc770.id,
        name: `${payslip.period} Bordro Tahakkuku — ${empName}`,
        debit: totalExpense,
        credit: 0,
      },
      // 2. Alacak: 335 Personele Borçlar (Net Maaş)
      {
        accountId: acc335.id,
        name: `Net Ödenecek Ücret — ${empName}`,
        debit: 0,
        credit: netSalary,
      },
    ]

    // 3. Alacak: 360 Ödenecek Vergi ve Fonlar
    if (totalTax > 0 && acc360) {
      journalItems.push({
        accountId: acc360.id,
        name: `Bordro Gelir & Damga Vergisi Kesintisi — ${empName}`,
        debit: 0,
        credit: totalTax,
      })
    }

    // 4. Alacak: 361 Ödenecek Sosyal Güvenlik Kesintileri
    if (totalSgk > 0 && acc361) {
      journalItems.push({
        accountId: acc361.id,
        name: `Bordro SGK & İşsizlik Prim Kesintisi (İşçi+İşveren) — ${empName}`,
        debit: 0,
        credit: totalSgk,
      })
    }

    const entry = await this.createManualJournalEntry({
      date: today,
      journalType: 'general',
      ref: `PAY/${payslip.period}/${payslip.id}`,
      notes: `${empName} ${payslip.period} dönemi bordro tahakkuk yevmiye fişi.`,
      items: journalItems,
    })

    payslip.status = 'confirmed'
    await payslip.save()

    await audit.log({
      module: 'hr',
      action: 'Bordro Muhasebeleştirildi',
      summary: `${payslip.period} dönemi bordrosu (${empName}) genel muhasebeye aktarıldı (${entry.name}).`,
      details: `Toplam Gider: ₺${totalExpense.toLocaleString('tr-TR')}, Net Maaş: ₺${netSalary.toLocaleString('tr-TR')}`,
      entityType: 'account_journal_entry',
      entityId: entry.id,
    })

    return entry
  }
}

export default new GeneralLedgerService()

