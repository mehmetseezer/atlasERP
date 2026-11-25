import type { HttpContext } from '@adonisjs/core/http'
import BankStatement from '../models/bank_statement.ts'
import AccountAccount from '../models/account_account.ts'
import bankReconciliationService from '../services/bank_reconciliation_service.ts'

export default class BankStatementController {
  /**
   * 🏦 Banka Ekstreleri Listesi
   */
  async index({ view }: HttpContext) {
    const statements = await BankStatement.query()
      .preload('account')
      .preload('lines')
      .orderBy('date', 'desc')
      .orderBy('id', 'desc')

    const bankAccounts = await AccountAccount.query().where('type', 'asset').orderBy('code', 'asc')

    // İstatistikler
    let totalUnreconciledLines = 0
    for (const st of statements) {
      totalUnreconciledLines += st.lines.filter((l) => !l.isReconciled).length
    }

    return view.render('invoicing::accounting/bank_statements/index', {
      statements,
      bankAccounts,
      stats: {
        totalStatements: statements.length,
        totalUnreconciledLines,
      },
    })
  }

  /**
   * ➕ Yeni Ekstre Oluşturma / CSV İçe Aktarma
   */
  async store({ request, response, session }: HttpContext) {
    const payload = request.only([
      'name',
      'date',
      'account_id',
      'starting_balance',
      'ending_balance',
      'notes',
      'csv_content',
    ])
    const csvFile = request.file('csv_file')

    let lines: Array<{ date: string; paymentRef: string; partnerName?: string; amount: number }> =
      []

    if (csvFile && csvFile.tmpPath) {
      const fs = await import('node:fs')
      const fileContent = fs.readFileSync(csvFile.tmpPath, 'utf-8')
      lines = bankReconciliationService.parseCsv(fileContent)
    } else if (payload.csv_content && payload.csv_content.trim().length > 0) {
      lines = bankReconciliationService.parseCsv(payload.csv_content)
    } else {
      // Form satırları (manuel giriş)
      const rawDates = request.input('line_date', [])
      const rawRefs = request.input('line_ref', [])
      const rawPartners = request.input('line_partner', [])
      const rawAmounts = request.input('line_amount', [])

      if (Array.isArray(rawDates)) {
        for (const [i, rawDate] of rawDates.entries()) {
          const amount = Number(rawAmounts[i]) || 0
          if (amount !== 0) {
            lines.push({
              date: rawDate || payload.date,
              paymentRef: rawRefs[i] || 'Banka Hareketi',
              partnerName: rawPartners[i] || '',
              amount,
            })
          }
        }
      }
    }

    if (lines.length === 0) {
      session.flash('errors', {
        general: 'Ekstrede işlenecek geçerli bir hareket satırı bulunamadı.',
      })
      return response.redirect().back()
    }

    const statement = await bankReconciliationService.createStatement({
      name: payload.name || `Banka Ekstresi - ${payload.date}`,
      date: payload.date || new Date().toISOString().split('T')[0],
      accountId: payload.account_id ? Number(payload.account_id) : null,
      startingBalance: payload.starting_balance ? Number(payload.starting_balance) : 0,
      endingBalance: payload.ending_balance ? Number(payload.ending_balance) : 0,
      notes: payload.notes,
      lines,
    })

    session.flash(
      'success',
      `"${statement.name}" banka ekstresi (${lines.length} satır) başarıyla yüklendi!`
    )
    return response.redirect().toRoute('accounting.bank_statements.reconcile', { id: statement.id })
  }

  /**
   * ⚖️ İnteraktif Banka Mutabakatı Çalışma Masası (Odoo Style)
   */
  async reconcile({ params, view }: HttpContext) {
    const statement = await BankStatement.query()
      .where('id', params.id)
      .preload('account')
      .preload('lines', (query) => {
        query.preload('partner').preload('invoice').preload('journalEntry').orderBy('id', 'asc')
      })
      .firstOrFail()

    // Her satır için akıllı eşleştirme önerilerini hesapla
    const linesWithSuggestions = await Promise.all(
      statement.lines.map(async (line) => {
        if (line.isReconciled) {
          return { line, suggestions: [] }
        }
        const suggestions = await bankReconciliationService.findMatchingSuggestions(line)
        return { line, suggestions }
      })
    )

    const chartOfAccounts = await AccountAccount.query().orderBy('code', 'asc')

    return view.render('invoicing::accounting/bank_statements/reconcile', {
      statement,
      linesWithSuggestions,
      chartOfAccounts,
    })
  }

  /**
   * ⚡ Tek Tıkla Fatura veya Hesap ile Eşleme
   */
  async processReconcile({ params, request, response, session }: HttpContext) {
    const lineId = params.lineId
    const { invoice_id: invoiceId, account_code: accountCode, notes } = request.all()

    try {
      if (invoiceId) {
        await bankReconciliationService.reconcileWithInvoice(Number(lineId), Number(invoiceId))
        session.flash('success', 'Banka satırı fatura ile başarıyla eşlendi ve ödeme işlendi!')
      } else if (accountCode) {
        await bankReconciliationService.reconcileDirectAccount(Number(lineId), accountCode, notes)
        session.flash('success', `Banka satırı [${accountCode}] hesabı ile doğrudan kapatıldı!`)
      } else {
        session.flash('errors', { general: 'Lütfen bir fatura veya muhasebe hesabı seçiniz.' })
      }
    } catch (error: unknown) {
      session.flash('errors', {
        general: (error as Error)?.message || 'Mutabakat işlemi sırasında hata oluştu.',
      })
    }

    return response.redirect().back()
  }
}
