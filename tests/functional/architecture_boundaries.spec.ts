import { test } from '@japa/runner'
import financialReportService from '../../addons/invoicing/services/financial_report_service.ts'
import generalLedgerService from '../../addons/invoicing/services/general_ledger_service.ts'
import { ReferenceGuardRegistry, referenceGuard } from '../../app/core/utils/reference_guard.ts'
import Contact from '../../addons/contacts/models/contact.ts'
import Invoice from '../../addons/invoicing/models/invoice.ts'

test.group('Phase D: Modular Boundaries & FinancialReportService Separation', () => {
  test('M1: FinancialReportService produces consistent Trial Balance, Balance Sheet and Income Statement', async ({
    assert,
  }) => {
    const directTrial = await financialReportService.getTrialBalance()
    const delegatedTrial = await generalLedgerService.getTrialBalance()

    assert.equal(directTrial.totalDebitSum, delegatedTrial.totalDebitSum)
    assert.equal(directTrial.totalCreditSum, delegatedTrial.totalCreditSum)
    assert.isTrue(directTrial.isBalanced)

    const bs = await financialReportService.getBalanceSheet()
    assert.isTrue(bs.isBalanced)

    const pnl = await financialReportService.getIncomeStatement()
    assert.equal(pnl.netProfit, pnl.grossProfit - pnl.operatingExpenses)
  })

  test('M2: ReferenceGuardRegistry reports blocking modules and unregisters cleanly when module disabled', async ({
    assert,
  }) => {
    const registry = new ReferenceGuardRegistry()
    registry.register('product', 'sales', 'Sales Lines', async () => 3)
    registry.register('product', 'mrp', 'BoM Lines', async () => 0)

    const blocking = await registry.findBlockingReferences('product', 42)
    assert.lengthOf(blocking, 1)
    assert.equal(blocking[0].module, 'sales')
    assert.equal(blocking[0].count, 3)

    await assert.rejects(
      () => registry.assertCanDelete('product', 42, 'Widget'),
      /Sales Lines \(3\)/
    )

    // Disabling 'sales' removes its guard without breaking the registry
    registry.unregisterModule('sales')
    const afterUnregister = await registry.findBlockingReferences('product', 42)
    assert.lengthOf(afterUnregister, 0)
  })

  test('M3: Active ERP addons register contact reference guards automatically on boot', async ({
    assert,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const contact = await Contact.create({
      name: `Guarded Contact ${suffix}`,
      isCustomer: true,
    })

    // Initially no references
    const initialRefs = await referenceGuard.findBlockingReferences('contact', contact.id)
    assert.lengthOf(initialRefs, 0)

    // Create an invoice referencing this contact -> invoicing guard must block deletion
    await Invoice.create({
      ref: `INV-REF-${suffix}`,
      type: 'out_invoice',
      contactId: contact.id,
      invoiceDate: '2026-11-25',
      status: 'draft',
      paymentState: 'not_paid',
      untaxedAmount: 100,
      taxAmount: 20,
      totalAmount: 120,
      amountPaid: 0,
      amountResidual: 120,
    })

    const blocking = await referenceGuard.findBlockingReferences('contact', contact.id)
    assert.isAbove(blocking.length, 0)
    assert.isTrue(blocking.some((b) => b.module === 'invoicing' && b.count === 1))
  })
})
