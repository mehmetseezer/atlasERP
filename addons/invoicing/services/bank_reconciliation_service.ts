import BankStatement from '../models/bank_statement.ts'
import BankStatementLine from '../models/bank_statement_line.ts'
import Invoice from '../models/invoice.ts'
import Contact from '../../contacts/models/contact.ts'
import AccountAccount from '../models/account_account.ts'
import AccountReconcileModel from '../models/account_reconcile_model.ts'
import invoicingService from './invoicing_service.ts'
import generalLedgerService from './general_ledger_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { roundMoney } from '../../../app/utils/money.ts'

export interface MatchSuggestion {
  invoice: Invoice
  matchType: 'exact_amount' | 'partner_match' | 'ref_match' | 'tolerance_match' | 'partial'
  confidence: number // 0 - 100
  suggestedWriteOff?: number
}

export interface ReconcileOptions {
  writeOffAccountId?: number | null
  writeOffAmount?: number
  writeOffNotes?: string
}

export class BankReconciliationService {
  /**
   * 📥 CSV formatındaki banka ekstresini ayrıştırır ve satır listesi üretir
   */
  parseCsv(
    content: string
  ): Array<{ date: string; paymentRef: string; partnerName: string; amount: number }> {
    const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0)
    const result: Array<{ date: string; paymentRef: string; partnerName: string; amount: number }> =
      []

    // Başlık satırını atla (varsa)
    const startIndex =
      lines[0].toLowerCase().includes('tarih') || lines[0].toLowerCase().includes('date') ? 1 : 0

    for (let i = startIndex; i < lines.length; i++) {
      const row = lines[i].split(/[;,,\t]/).map((c) => c.trim().replace(/^["']|["']$/g, ''))
      if (row.length < 3) continue

      const dateStr = row[0] // YYYY-MM-DD veya DD.MM.YYYY
      let date = dateStr
      if (dateStr.includes('.')) {
        const parts = dateStr.split('.')
        if (parts.length === 3) {
          date = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`
        }
      }

      const paymentRef = row[1] || 'Banka Hareketi'
      const partnerName = row.length >= 4 ? row[2] : ''
      const amountRaw = row.length >= 4 ? row[3] : row[2]

      const cleanAmountStr = amountRaw.replace(/\s/g, '').replace(/\./g, '').replace(',', '.')
      const amount = Number(cleanAmountStr) || 0

      if (amount !== 0) {
        result.push({
          date: date || new Date().toISOString().split('T')[0],
          paymentRef,
          partnerName,
          amount,
        })
      }
    }

    return result
  }

  /**
   * 🏦 Yeni Banka Ekstresi ve Satırlarını Oluşturur
   */
  async createStatement(data: {
    name: string
    date: string
    accountId?: number | null
    startingBalance?: number
    endingBalance?: number
    notes?: string
    lines: Array<{
      date: string
      paymentRef: string
      partnerName?: string
      amount: number
      partnerId?: number
    }>
  }): Promise<BankStatement> {
    await generalLedgerService.ensureDefaultAccounts()

    let accountId = data.accountId
    if (!accountId) {
      const bankAcc = await AccountAccount.findBy('code', '102')
      accountId = bankAcc ? bankAcc.id : null
    }

    const statement = await BankStatement.create({
      name: data.name,
      date: data.date,
      accountId,
      startingBalance: Number(data.startingBalance) || 0,
      endingBalance: Number(data.endingBalance) || 0,
      status: 'draft',
      notes: data.notes || null,
    })

    for (const l of data.lines) {
      // Otomatik cari eşleşmesi dene
      let partnerId = l.partnerId || null
      if (!partnerId && l.partnerName) {
        const contact = await Contact.query()
          .whereILike('name', `%${l.partnerName}%`)
          .orWhereILike('company', `%${l.partnerName}%`)
          .first()
        if (contact) partnerId = contact.id
      }

      await BankStatementLine.create({
        statementId: statement.id,
        date: l.date,
        paymentRef: l.paymentRef,
        partnerName: l.partnerName || null,
        partnerId,
        amount: Number(l.amount) || 0,
        isReconciled: false,
      })
    }

    await audit.log({
      module: 'invoicing',
      action: 'Banka Ekstresi İçe Aktarıldı',
      summary: `"${statement.name}" banka ekstresi (${data.lines.length} satır) sisteme yüklendi.`,
      entityType: 'bank_statement',
      entityId: statement.id,
    })

    return statement
  }

  /**
   * 🎯 Ekstre Satırı İçin Açık Faturalarla Akıllı Eşleştirme Önerileri Üretir (Kural Modellerini Destekler)
   */
  async findMatchingSuggestions(line: BankStatementLine): Promise<MatchSuggestion[]> {
    const isIncome = Number(line.amount) > 0
    const targetType = isIncome ? 'out_invoice' : 'in_invoice'
    const absAmount = Math.abs(Number(line.amount))

    // Henüz tamamen ödenmemiş onaylı faturaları getir
    const openInvoices = await Invoice.query()
      .where('type', targetType)
      .where('status', 'posted')
      .where('payment_state', '!=', 'paid')
      .preload('contact')

    const suggestions: MatchSuggestion[] = []

    for (const inv of openInvoices) {
      let confidence = 0
      let matchType: MatchSuggestion['matchType'] = 'partial'
      let suggestedWriteOff: number | undefined

      const residual = Number(inv.amountResidual) || Number(inv.totalAmount) || 0

      // 1. Tutar Birebir Eşleşmesi
      if (Math.abs(residual - absAmount) < 0.01) {
        confidence += 60
        matchType = 'exact_amount'
      }

      // 2. Fatura No / Referans Eşleşmesi (Açıklama içinde geçiyor mu?)
      if (
        inv.ref &&
        line.paymentRef &&
        line.paymentRef.toUpperCase().includes(inv.ref.toUpperCase())
      ) {
        confidence += 40
        matchType = 'ref_match'
      }

      // 3. Cari Unvanı Eşleşmesi
      if (inv.contact) {
        const contactName = inv.contact.name.toLowerCase()
        const companyName = (inv.contact.company || '').toLowerCase()
        const lineText = `${line.partnerName || ''} ${line.paymentRef}`.toLowerCase()

        if (lineText.includes(contactName) || (companyName && lineText.includes(companyName))) {
          confidence += 30
          if (matchType !== 'exact_amount' && matchType !== 'ref_match') {
            matchType = 'partner_match'
          }
        }
      }

      // 4. Tolerans / Banka Masrafı Eşleşmesi (Fark <= 500 TL gibi durumlarda)
      const diff = roundMoney(residual - absAmount)
      if (diff > 0 && diff <= 500 && (matchType === 'ref_match' || matchType === 'partner_match')) {
        confidence += 20
        suggestedWriteOff = diff
      }

      if (confidence > 0) {
        suggestions.push({
          invoice: inv,
          matchType,
          confidence: Math.min(100, confidence),
          suggestedWriteOff,
        })
      }
    }

    // Güvenilirlik skoruna göre azalan sırada sırala
    return suggestions.sort((a, b) => b.confidence - a.confidence)
  }

  /**
   * ⚡ Ekstre Satırını Faturayla Eşleyip Muhasebeleştirir & Mutabakatı Tamamlar
   * Kural bazlı Write-off / Banka komisyonu fark kapatmasını ve çift taraflı dengeyi sağlar.
   */
  async reconcileWithInvoice(
    lineId: number,
    invoiceId: number,
    options?: ReconcileOptions
  ): Promise<void> {
    const line = await BankStatementLine.findOrFail(lineId)
    const invoice = await Invoice.query().where('id', invoiceId).preload('contact').firstOrFail()

    const paymentAmount = Math.abs(Number(line.amount))
    const writeOffAmount = options?.writeOffAmount || 0

    // 1. Faturaya Tahsilat / Ödeme Kaydı İşle
    const { invoice: updatedInv } = await invoicingService.registerPayment(
      invoice.id,
      paymentAmount,
      'bank_transfer',
      `Banka Ekstresi: ${line.paymentRef}`,
      `Ekstre Satır Ref: #${line.id} - ${line.partnerName || ''}`,
      {
        paymentDate: line.date,
      }
    )

    // 2. Eğer Write-off / Banka Masrafı farkı varsa ve hesap belirtilmişse yevmiyede kapat
    if (writeOffAmount > 0) {
      await generalLedgerService.ensureDefaultAccounts()
      let writeOffAccount: AccountAccount | null = null

      if (options?.writeOffAccountId) {
        writeOffAccount = await AccountAccount.find(options.writeOffAccountId)
      }
      if (!writeOffAccount) {
        // Varsayılan olarak 653 Komisyon veya 770 Genel Yönetim
        writeOffAccount =
          (await AccountAccount.findBy('code', '653')) ||
          (await AccountAccount.findBy('code', '770'))
      }

      if (writeOffAccount) {
        const arAccount =
          (await AccountAccount.findBy('code', '120')) ||
          (await AccountAccount.findBy('code', '320'))
        if (arAccount) {
          await generalLedgerService.createManualJournalEntry({
            name: `YEV-WRITEOFF-${Date.now().toString().slice(-6)}`,
            date: line.date,
            journalType: 'general',
            ref: `Write-off: ${line.paymentRef}`,
            notes: options?.writeOffNotes || `Banka mutabakat farkı (${writeOffAccount.name})`,
            items: [
              {
                accountId: writeOffAccount.id,
                name: `Mutabakat Farkı / Masraf`,
                debit: writeOffAmount,
                credit: 0,
              },
              {
                accountId: arAccount.id,
                name: `Cari Fark Kapatma`,
                debit: 0,
                credit: writeOffAmount,
              },
            ],
          })
        }
      }

      // Faturanın kalan tutarını sıfırla
      updatedInv.amountResidual = Math.max(
        0,
        roundMoney(Number(updatedInv.amountResidual) - writeOffAmount)
      )
      if (updatedInv.amountResidual === 0) {
        updatedInv.paymentState = 'paid'
      }
      await updatedInv.save()
    }

    // 3. Satırı Faturaya Bağla ve Mutabık İşaretle
    const statement = await BankStatement.find(line.statementId)

    line.invoiceId = invoice.id
    line.partnerId = invoice.contactId
    line.isReconciled = true
    line.notes = `Fatura (${invoice.ref}) ile mutabakat sağlandı.${writeOffAmount > 0 ? ` [₺${writeOffAmount} Fark Write-off yapıldı]` : ''}`
    await line.save()

    // 4. Ekstredeki tüm satırlar mutabık ise ekstre durumunu posted yap
    if (statement) {
      const remainingUnreconciled = await BankStatementLine.query()
        .where('statementId', statement.id)
        .where('isReconciled', false)
        .count('* as count')
        .first()

      const count = Number(remainingUnreconciled?.$extras?.count || 0)
      if (count === 0) {
        statement.status = 'posted'
        await statement.save()
      }
    }

    await audit.log({
      module: 'invoicing',
      action: 'Banka Mutabakatı Tamamlandı',
      summary: `Ekstre Satırı #${line.id} (${line.paymentRef}) ➔ Fatura "${invoice.ref}" (₺${paymentAmount.toLocaleString('tr-TR')}) ile eşlendi.`,
      entityType: 'bank_statement_line',
      entityId: line.id,
    })
  }

  /**
   * 🤖 Kural Modelleri (AccountReconcileModel) Üzerinden Otomatik Mutabakat Motoru
   */
  async autoReconcileStatement(statementId: number): Promise<{ reconciledCount: number }> {
    const lines = await BankStatementLine.query()
      .where('statement_id', statementId)
      .where('is_reconciled', false)

    const rules = await AccountReconcileModel.query().where('auto_validate', true)
    let reconciledCount = 0

    for (const line of lines) {
      const suggestions = await this.findMatchingSuggestions(line)
      if (suggestions.length > 0) {
        const topMatch = suggestions[0]
        const matchedRule = rules.find(
          (r) => r.matchType === topMatch.matchType.replace('_match', '')
        )
        const threshold = matchedRule ? 70 : 80

        if (topMatch.confidence >= threshold) {
          await this.reconcileWithInvoice(line.id, topMatch.invoice.id, {
            writeOffAmount: topMatch.suggestedWriteOff || 0,
            writeOffAccountId: matchedRule?.writeOffAccountId || null,
          })
          reconciledCount++
        }
      }
    }

    return { reconciledCount }
  }

  /**
   * ⚖️ Ekstre Satırını Doğrudan Gider/Gelir Hesabı ile Eşleme (Örn: 770 Banka Masrafı)
   */
  async reconcileDirectAccount(lineId: number, accountCode: string, notes?: string): Promise<void> {
    const line = await BankStatementLine.findOrFail(lineId)
    await generalLedgerService.ensureDefaultAccounts()

    const targetAccount = await AccountAccount.findByOrFail('code', accountCode)
    const bankAccount = await AccountAccount.findByOrFail('code', '102')

    const amount = Math.abs(Number(line.amount))
    const isIncome = Number(line.amount) > 0

    // Yevmiye Fişi Oluştur
    const journalName = `YEV-BNK-${Date.now().toString().slice(-6)}`
    const entry = await generalLedgerService.createManualJournalEntry({
      name: journalName,
      date: line.date,
      journalType: 'bank',
      ref: line.paymentRef,
      notes: notes || line.paymentRef,
      items: isIncome
        ? [
            { accountId: bankAccount.id, name: line.paymentRef, debit: amount, credit: 0 },
            { accountId: targetAccount.id, name: line.paymentRef, debit: 0, credit: amount },
          ]
        : [
            { accountId: targetAccount.id, name: line.paymentRef, debit: amount, credit: 0 },
            { accountId: bankAccount.id, name: line.paymentRef, debit: 0, credit: amount },
          ],
    })

    line.journalEntryId = entry.id
    line.isReconciled = true
    line.notes = `Hesap [${targetAccount.code} ${targetAccount.name}] ile kapatıldı.`
    await line.save()

    // Ekstre tamamlanma kontrolü
    const statement = await BankStatement.find(line.statementId)
    if (statement) {
      const remaining = await BankStatementLine.query()
        .where('statementId', statement.id)
        .where('isReconciled', false)
        .count('* as count')
        .first()
      if (Number(remaining?.$extras?.count || 0) === 0) {
        statement.status = 'posted'
        await statement.save()
      }
    }

    await audit.log({
      module: 'invoicing',
      action: 'Doğrudan Banka Hesabı Mutabakatı',
      summary: `Ekstre Satırı #${line.id} ➔ [${targetAccount.code}] hesabı ile muhasebeleştirildi.`,
      entityType: 'bank_statement_line',
      entityId: line.id,
    })
  }
}

export const bankReconciliationService = new BankReconciliationService()
export default bankReconciliationService
