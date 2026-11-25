import type { HttpContext } from '@adonisjs/core/http'
import AccountAccount from '../models/account_account.ts'
import AccountJournalEntry from '../models/account_journal_entry.ts'
import AccountJournalItem from '../models/account_journal_item.ts'
import Contact from '../../contacts/models/contact.ts'
import generalLedgerService from '../services/general_ledger_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import db from '@adonisjs/lucid/services/db'
import currencyService from '../../base/services/currency_service.ts'

export default class AccountingController {
  /**
   * 📜 Tekdüzen Hesap Planı Listesi (Chart of Accounts)
   */
  async chartOfAccounts({ view }: HttpContext) {
    await generalLedgerService.syncMissingInvoiceJournals()
    const trial = await generalLedgerService.getTrialBalance()

    return view.render('invoicing::accounting/chart_of_accounts', {
      accounts: trial.items,
      totalDebitSum: trial.totalDebitSum,
      totalCreditSum: trial.totalCreditSum,
    })
  }

  /**
   * ➕ Yeni Muhasebe Hesabı Ekle
   */
  async storeAccount({ request, response, session }: HttpContext) {
    const code = (request.input('code') || '').trim()
    const name = (request.input('name') || '').trim()
    const type = request.input('type') || 'asset'

    if (!code || !name) {
      session.flash('error', 'Hesap kodu ve hesap adı zorunludur.')
      return response.redirect().back()
    }

    const existing = await AccountAccount.findBy('code', code)
    if (existing) {
      session.flash('error', `"${code}" hesap kodu zaten tanımlı.`)
      return response.redirect().back()
    }

    const baseCurrency = await currencyService.getBaseCurrency()

    const account = await AccountAccount.create({
      code,
      name,
      type,
      currency: baseCurrency.code,
      reconcile: true,
      isActive: true,
    })

    await audit.log({
      module: 'invoicing',
      action: 'Hesap Planı Kaydı Açıldı',
      summary: `[${account.code}] "${account.name}" muhasebe hesabı tanımlandı.`,
      entityType: 'account_account',
      entityId: account.id,
    })

    session.flash('success', `[${account.code}] "${account.name}" hesabı başarıyla kaydedildi.`)
    return response.redirect('/invoicing/chart-of-accounts')
  }

  /**
   * 📑 Yevmiye Defteri (Journal Entries) Listesi
   */
  async journalEntries({ view, request }: HttpContext) {
    await generalLedgerService.syncMissingInvoiceJournals()
    const searchQuery = (request.input('q') || '').trim()
    const typeFilter = request.input('type', 'all')

    let query = AccountJournalEntry.query()
      .preload('items', (iq) => iq.preload('account'))
      .orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((q) => {
        q.whereILike('name', `%${searchQuery}%`)
          .orWhereILike('ref', `%${searchQuery}%`)
          .orWhereILike('notes', `%${searchQuery}%`)
      })
    }

    if (typeFilter && typeFilter !== 'all') {
      query = query.where('journal_type', typeFilter)
    }

    const entries = await query

    const formattedEntries = entries.map((e) => {
      const debitTotal = e.items.reduce((sum, item) => sum + Number(item.debit || 0), 0)
      const creditTotal = e.items.reduce((sum, item) => sum + Number(item.credit || 0), 0)
      return {
        id: e.id,
        name: e.name,
        date: e.date,
        journalType: e.journalType,
        ref: e.ref || '—',
        notes: e.notes || '—',
        status: e.status,
        debitTotal,
        creditTotal,
        isBalanced: Math.abs(debitTotal - creditTotal) < 0.01,
        itemCount: e.items.length,
      }
    })

    return view.render('invoicing::accounting/journals', {
      entries: formattedEntries,
      searchQuery,
      typeFilter,
    })
  }

  /**
   * ➕ Yeni Serbest Yevmiye Fişi Formu
   */
  async createJournalEntry({ view }: HttpContext) {
    const [accounts, contacts] = await Promise.all([
      AccountAccount.query().where('is_active', true).orderBy('code', 'asc'),
      Contact.query().orderBy('name', 'asc'),
    ])

    return view.render('invoicing::accounting/journal_form', {
      entry: null,
      accounts,
      contacts,
      today: new Date().toISOString().split('T')[0],
    })
  }

  /**
   * 💾 Yeni Yevmiye Fişi Kaydet (Borç = Alacak Denklik Kalkanı)
   */
  async storeJournalEntry({ request, response, session }: HttpContext) {
    const date = request.input('date') || new Date().toISOString().split('T')[0]
    const journalType = request.input('journal_type') || 'general'
    const ref = (request.input('ref') || '').trim() || null
    const notes = (request.input('notes') || '').trim() || null
    const linesInput = request.input('lines', [])

    if (!Array.isArray(linesInput) || linesInput.length < 2) {
      session.flash('error', 'Yevmiye fişi en az 2 kalem (1 Borç, 1 Alacak) içermelidir.')
      return response.redirect().back()
    }

    let totalDebit = 0
    let totalCredit = 0
    const validLines: Array<{
      accountId: number
      contactId: number | null
      name: string
      debit: number
      credit: number
    }> = []

    for (const line of linesInput) {
      const accountId = Number(line.account_id)
      const contactId = line.contact_id ? Number(line.contact_id) : null
      const lineName = (line.name || 'Yevmiye Hareketi').trim()
      const debit = Number(line.debit) || 0
      const credit = Number(line.credit) || 0

      if (accountId > 0 && (debit > 0 || credit > 0)) {
        totalDebit += debit
        totalCredit += credit
        validLines.push({ accountId, contactId, name: lineName, debit, credit })
      }
    }

    if (Math.abs(totalDebit - totalCredit) > 0.01) {
      session.flash(
        'error',
        `Yevmiye fişi dengede değil! Toplam Borç (₺${totalDebit.toFixed(2)}) ve Toplam Alacak (₺${totalCredit.toFixed(2)}) eşit olmalıdır.`
      )
      return response.redirect().back()
    }

    const name = await generalLedgerService.generateJournalReference()

    let createdId = 0
    await db.transaction(async (trx) => {
      const entry = new AccountJournalEntry()
      entry.useTransaction(trx)
      entry.name = name
      entry.date = date
      entry.journalType = journalType
      entry.ref = ref
      entry.notes = notes
      entry.status = 'posted'
      await entry.save()

      createdId = entry.id

      for (const vl of validLines) {
        const item = new AccountJournalItem()
        item.useTransaction(trx)
        item.entryId = entry.id
        item.accountId = vl.accountId
        item.contactId = vl.contactId
        item.name = vl.name
        item.debit = vl.debit
        item.credit = vl.credit
        await item.save()
      }
    })

    await audit.log({
      module: 'invoicing',
      action: 'Yevmiye Fişi Oluşturuldu',
      summary: `[${name}] yevmiye fişi kaydedildi.`,
      details: `Toplam Tutar: ₺${totalDebit.toLocaleString('tr-TR')}, Satır: ${validLines.length}`,
      entityType: 'account_journal_entry',
      entityId: createdId,
    })

    session.flash('success', `[${name}] yevmiye fişi başarıyla kaydedildi.`)
    return response.redirect(`/invoicing/journals/${createdId}`)
  }

  /**
   * 🔍 Yevmiye Fişi Detay Görünümü
   */
  async showJournalEntry({ view, params, response, session }: HttpContext) {
    const entry = await AccountJournalEntry.query()
      .where('id', params.id)
      .preload('items', (iq) => iq.preload('account').preload('contact'))
      .first()

    if (!entry) {
      session.flash('error', 'Yevmiye fişi bulunamadı.')
      return response.redirect('/invoicing/journals')
    }

    const totalDebit = entry.items.reduce((sum, item) => sum + Number(item.debit || 0), 0)
    const totalCredit = entry.items.reduce((sum, item) => sum + Number(item.credit || 0), 0)

    return view.render('invoicing::accounting/journal_detail', {
      entry,
      totalDebit,
      totalCredit,
    })
  }

  /**
   * 📊 Mizan Raporu Ekranı (Trial Balance)
   */
  async trialBalance({ view }: HttpContext) {
    await generalLedgerService.syncMissingInvoiceJournals()
    const report = await generalLedgerService.getTrialBalance()
    return view.render('invoicing::accounting/trial_balance', { report })
  }

  /**
   * 📑 Bilanço Raporu Ekranı (Balance Sheet)
   */
  async balanceSheet({ view }: HttpContext) {
    await generalLedgerService.syncMissingInvoiceJournals()
    const report = await generalLedgerService.getBalanceSheet()
    return view.render('invoicing::accounting/balance_sheet', { report })
  }

  /**
   * 📈 Gelir Tablosu Raporu Ekranı (Income Statement)
   */
  async incomeStatement({ view }: HttpContext) {
    await generalLedgerService.syncMissingInvoiceJournals()
    const report = await generalLedgerService.getIncomeStatement()
    return view.render('invoicing::accounting/income_statement', { report })
  }
}
