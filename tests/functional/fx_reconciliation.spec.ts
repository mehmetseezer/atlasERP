import { test } from '@japa/runner'
import currencyService from '../../addons/base/services/currency_service.ts'
import Currency from '../../addons/base/models/currency.ts'
import Contact from '../../addons/contacts/models/contact.ts'
import Invoice from '../../addons/invoicing/models/invoice.ts'
import AccountJournalEntry from '../../addons/invoicing/models/account_journal_entry.ts'
import invoicingService from '../../addons/invoicing/services/invoicing_service.ts'
import generalLedgerService from '../../addons/invoicing/services/general_ledger_service.ts'

test.group('Odoo-Grade Multi-Currency & 646/656 FX Reconciliation Engine', (group) => {
  let customerContact: Contact
  let vendorContact: Contact
  let usdCurrency: Currency
  let eurCurrency: Currency

  group.setup(async () => {
    await currencyService.ensureSeed()
    await currencyService.setBaseCurrency('TRY')
    await generalLedgerService.ensureDefaultAccounts()

    usdCurrency = await Currency.query().where('code', 'USD').firstOrFail()
    eurCurrency = await Currency.query().where('code', 'EUR').firstOrFail()

    customerContact = await Contact.firstOrCreate(
      { email: 'fx-client@example.com' },
      { name: 'Global Tech Corp (Export)', type: 'company', company: 'Global Tech' }
    )

    vendorContact = await Contact.firstOrCreate(
      { email: 'fx-vendor@example.com' },
      { name: 'Euro Parts GmbH (Import)', type: 'company', company: 'Euro Parts' }
    )
  })

  test('Customer invoice collection with FX Gain correctly credits 646 Kambiyo Kârları and balances journal', async ({
    assert,
  }) => {
    // Fatura kesimi: 1.000 USD @ 35.0000 ₺ = 35.000 ₺
    const invRef = `INV-FX-${Date.now()}`
    const invoice = await Invoice.create({
      ref: invRef,
      type: 'out_invoice',
      contactId: customerContact.id,
      invoiceDate: '2026-08-01',
      status: 'posted',
      paymentState: 'not_paid',
      currencyId: usdCurrency.id,
      currencyRate: 35.0,
      amountTotalCurrency: 1000,
      untaxedAmount: 29166.67,
      taxAmount: 5833.33,
      totalAmount: 35000,
      amountPaid: 0,
      amountResidual: 35000,
    })

    // Tahsilat anı: Kur 36.5000 ₺'ye yükseldi (+1.500 ₺ Kambiyo Kârı)
    const { invoice: updatedInvoice, payment } = await invoicingService.registerPayment(
      invoice.id,
      36500, // 1000 USD * 36.5
      'bank_transfer',
      'SWIFT-USD-001',
      'Müşteri döviz tahsilatı',
      {
        paymentDate: '2026-08-20',
        currencyRate: 36.5,
        amountCurrency: 1000,
      }
    )

    assert.equal(updatedInvoice.paymentState, 'paid')
    assert.equal(Number(updatedInvoice.amountResidual), 0)
    assert.equal(Number(payment.amount), 36500)
    assert.equal(Number(payment.fxAmount), 1500)
    assert.isNotNull(payment.journalEntryId)

    // Yevmiye Fişini İncele
    const journal = await AccountJournalEntry.query()
      .where('id', payment.journalEntryId!)
      .preload('items', (q) => q.preload('account'))
      .firstOrFail()

    let totalDebit = 0
    let totalCredit = 0
    let bankDebit = 0
    let receivableCredit = 0
    let fxGainCredit = 0

    for (const item of journal.items) {
      totalDebit += Number(item.debit)
      totalCredit += Number(item.credit)

      if (item.account.code === '102') bankDebit = Number(item.debit)
      if (item.account.code === '120') receivableCredit = Number(item.credit)
      if (item.account.code === '646') fxGainCredit = Number(item.credit)
    }

    assert.equal(bankDebit, 36500, '102 Banka fiili giren 36.500 ₺ borç kaydedilmeli')
    assert.equal(receivableCredit, 35000, '120 Alıcılar faturadaki 35.000 ₺ ile kapanmalı')
    assert.equal(fxGainCredit, 1500, '646 Kambiyo Kârları hesabına 1.500 ₺ alacak kaydedilmeli')
    assert.equal(totalDebit, totalCredit, 'Yevmiye fişi borç ve alacak toplamı tam eşit olmalı')
  })

  test('Customer invoice collection with FX Loss correctly debits 656 Kambiyo Zararları and balances journal', async ({
    assert,
  }) => {
    // Fatura kesimi: 1.000 USD @ 35.0000 ₺ = 35.000 ₺
    const invRef = `INV-FX-LOSS-${Date.now()}`
    const invoice = await Invoice.create({
      ref: invRef,
      type: 'out_invoice',
      contactId: customerContact.id,
      invoiceDate: '2026-08-01',
      status: 'posted',
      paymentState: 'not_paid',
      currencyId: usdCurrency.id,
      currencyRate: 35.0,
      amountTotalCurrency: 1000,
      untaxedAmount: 29166.67,
      taxAmount: 5833.33,
      totalAmount: 35000,
      amountPaid: 0,
      amountResidual: 35000,
    })

    // Tahsilat anı: Kur 33.5000 ₺'ye düştü (-1.500 ₺ Kambiyo Zararı)
    const { invoice: updatedInvoice, payment } = await invoicingService.registerPayment(
      invoice.id,
      33500, // 1000 USD * 33.5
      'bank_transfer',
      'SWIFT-USD-002',
      'Müşteri döviz tahsilatı kur düşüşü',
      {
        paymentDate: '2026-08-25',
        currencyRate: 33.5,
        amountCurrency: 1000,
      }
    )

    assert.equal(updatedInvoice.paymentState, 'paid')
    assert.equal(Number(updatedInvoice.amountResidual), 0)
    assert.equal(Number(payment.amount), 33500)
    assert.equal(Number(payment.fxAmount), -1500)

    // Yevmiye Fişini İncele
    const journal = await AccountJournalEntry.query()
      .where('id', payment.journalEntryId!)
      .preload('items', (q) => q.preload('account'))
      .firstOrFail()

    let totalDebit = 0
    let totalCredit = 0
    let bankDebit = 0
    let receivableCredit = 0
    let fxLossDebit = 0

    for (const item of journal.items) {
      totalDebit += Number(item.debit)
      totalCredit += Number(item.credit)

      if (item.account.code === '102') bankDebit = Number(item.debit)
      if (item.account.code === '120') receivableCredit = Number(item.credit)
      if (item.account.code === '656') fxLossDebit = Number(item.debit)
    }

    assert.equal(bankDebit, 33500, '102 Banka fiili giren 33.500 ₺ borç kaydedilmeli')
    assert.equal(fxLossDebit, 1500, '656 Kambiyo Zararları hesabına 1.500 ₺ borç kaydedilmeli')
    assert.equal(receivableCredit, 35000, '120 Alıcılar faturadaki 35.000 ₺ ile kapanmalı')
    assert.equal(
      totalDebit,
      totalCredit,
      'Yevmiye fişi borç ve alacak toplamı tam eşit olmalı (35.000 ₺)'
    )
  })

  test('Vendor bill payment with FX Loss (rate rose) correctly debits 656 Kambiyo Zararları', async ({
    assert,
  }) => {
    // Tedarikçi Faturası: 1.000 EUR @ 38.0000 ₺ = 38.000 ₺
    const billRef = `BILL-FX-${Date.now()}`
    const bill = await Invoice.create({
      ref: billRef,
      type: 'in_invoice',
      contactId: vendorContact.id,
      invoiceDate: '2026-08-05',
      status: 'posted',
      paymentState: 'not_paid',
      currencyId: eurCurrency.id,
      currencyRate: 38.0,
      amountTotalCurrency: 1000,
      untaxedAmount: 38000,
      taxAmount: 0,
      totalAmount: 38000,
      amountPaid: 0,
      amountResidual: 38000,
    })

    // Ödeme anı: Kur 39.5000 ₺'ye yükseldi (Daha çok TL ödedik -> 1.500 ₺ ZARAR)
    const { invoice: updatedBill, payment } = await invoicingService.registerPayment(
      bill.id,
      39500, // 1000 EUR * 39.5
      'bank_transfer',
      'EUR-PAY-001',
      'Tedarikçiye ithalat ödemesi',
      {
        paymentDate: '2026-08-28',
        currencyRate: 39.5,
        amountCurrency: 1000,
      }
    )

    assert.equal(updatedBill.paymentState, 'paid')
    assert.equal(Number(updatedBill.amountResidual), 0)
    assert.equal(Number(payment.amount), 39500)
    assert.equal(Number(payment.fxAmount), -1500)

    const journal = await AccountJournalEntry.query()
      .where('id', payment.journalEntryId!)
      .preload('items', (q) => q.preload('account'))
      .firstOrFail()

    let payableDebit = 0
    let bankCredit = 0
    let fxLossDebit = 0
    let totalDebit = 0
    let totalCredit = 0

    for (const item of journal.items) {
      totalDebit += Number(item.debit)
      totalCredit += Number(item.credit)

      if (item.account.code === '320') payableDebit = Number(item.debit)
      if (item.account.code === '102') bankCredit = Number(item.credit)
      if (item.account.code === '656') fxLossDebit = Number(item.debit)
    }

    assert.equal(payableDebit, 38000, '320 Satıcılar faturadaki 38.000 ₺ ile borçtan düşmeli')
    assert.equal(fxLossDebit, 1500, '656 Kambiyo Zararları hesabına 1.500 ₺ borç yazılmalı')
    assert.equal(bankCredit, 39500, '102 Bankadan çıkan 39.500 ₺ alacak kaydedilmeli')
    assert.equal(
      totalDebit,
      totalCredit,
      'Yevmiye fişi borç ve alacak toplamı tam eşit olmalı (39.500 ₺)'
    )
  })

  test('Vendor bill payment with FX Gain (rate dropped) correctly credits 646 Kambiyo Kârları', async ({
    assert,
  }) => {
    // Tedarikçi Faturası: 1.000 EUR @ 38.0000 ₺ = 38.000 ₺
    const billRef = `BILL-FX-GAIN-${Date.now()}`
    const bill = await Invoice.create({
      ref: billRef,
      type: 'in_invoice',
      contactId: vendorContact.id,
      invoiceDate: '2026-08-05',
      status: 'posted',
      paymentState: 'not_paid',
      currencyId: eurCurrency.id,
      currencyRate: 38.0,
      amountTotalCurrency: 1000,
      untaxedAmount: 38000,
      taxAmount: 0,
      totalAmount: 38000,
      amountPaid: 0,
      amountResidual: 38000,
    })

    // Ödeme anı: Kur 36.5000 ₺'ye düştü (Daha az TL ödedik -> 1.500 ₺ KÂR)
    const { invoice: updatedBill, payment } = await invoicingService.registerPayment(
      bill.id,
      36500, // 1000 EUR * 36.5
      'bank_transfer',
      'EUR-PAY-002',
      'Tedarikçiye indirimli kurla ödeme',
      {
        paymentDate: '2026-08-30',
        currencyRate: 36.5,
        amountCurrency: 1000,
      }
    )

    assert.equal(updatedBill.paymentState, 'paid')
    assert.equal(Number(updatedBill.amountResidual), 0)
    assert.equal(Number(payment.amount), 36500)
    assert.equal(Number(payment.fxAmount), 1500)

    const journal = await AccountJournalEntry.query()
      .where('id', payment.journalEntryId!)
      .preload('items', (q) => q.preload('account'))
      .firstOrFail()

    let payableDebit = 0
    let bankCredit = 0
    let fxGainCredit = 0
    let totalDebit = 0
    let totalCredit = 0

    for (const item of journal.items) {
      totalDebit += Number(item.debit)
      totalCredit += Number(item.credit)

      if (item.account.code === '320') payableDebit = Number(item.debit)
      if (item.account.code === '102') bankCredit = Number(item.credit)
      if (item.account.code === '646') fxGainCredit = Number(item.credit)
    }

    assert.equal(payableDebit, 38000, '320 Satıcılar faturadaki 38.000 ₺ ile borçtan düşmeli')
    assert.equal(fxGainCredit, 1500, '646 Kambiyo Kârları hesabına 1.500 ₺ alacak yazılmalı')
    assert.equal(bankCredit, 36500, '102 Bankadan çıkan 36.500 ₺ alacak kaydedilmeli')
    assert.equal(
      totalDebit,
      totalCredit,
      'Yevmiye fişi borç ve alacak toplamı tam eşit olmalı (38.000 ₺)'
    )
  })
})
