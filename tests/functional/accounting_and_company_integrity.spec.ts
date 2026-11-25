import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import generalLedgerService from '../../addons/invoicing/services/general_ledger_service.ts'
import AccountJournalEntry from '../../addons/invoicing/models/account_journal_entry.ts'
import AccountJournalItem from '../../addons/invoicing/models/account_journal_item.ts'
import Invoice from '../../addons/invoicing/models/invoice.ts'
import Contact from '../../addons/contacts/models/contact.ts'
import Company from '../../addons/base/models/company.ts'
import Partner from '../../addons/base/models/partner.ts'
import {
  AccountingPeriodLockedError,
  PostedJournalImmutableError,
} from '../../addons/invoicing/errors.ts'
import { applyCompanyScope } from '../../app/core/utils/company_scope.ts'
import { LicenseManager } from '../../app/core/license/license_manager.ts'

test.group('Accounting Immutability, Multi-Company Scoping & Soft Delete (Phase A)', (group) => {
  group.each.teardown(() => {
    generalLedgerService.setLockDate(null)
  })

  test('A1: createJournalFromInvoice creates balanced debit/credit journal atomically', async ({
    assert,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const company = await Company.create({
      name: `GL Co ${suffix}`,
      code: `GLC_${suffix}`,
      isActive: true,
    })
    const contact = await Contact.create({
      name: `GL Customer ${suffix}`,
      isCustomer: true,
    })

    const invoice = await Invoice.create({
      companyId: company.id,
      ref: `INV-GL-${suffix}`,
      type: 'out_invoice',
      contactId: contact.id,
      invoiceDate: '2026-11-25',
      status: 'posted',
      paymentState: 'not_paid',
      untaxedAmount: 1000,
      taxAmount: 200,
      totalAmount: 1200,
      amountPaid: 0,
      amountResidual: 1200,
    })

    const entry = await generalLedgerService.createJournalFromInvoice(invoice.id)
    assert.isNotNull(entry)
    assert.equal(entry!.companyId, company.id)
    assert.equal(entry!.status, 'posted')

    const items = await AccountJournalItem.query().where('entry_id', entry!.id)
    assert.isAbove(items.length, 1)

    const totalDebit = items.reduce((sum, item) => sum + Number(item.debit || 0), 0)
    const totalCredit = items.reduce((sum, item) => sum + Number(item.credit || 0), 0)
    assert.closeTo(totalDebit, totalCredit, 0.001)
    assert.equal(totalDebit, 1200)
  })

  test('A2: Posted AccountJournalEntry cannot be updated or deleted (Immutable Ledger)', async ({
    assert,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const entry = await AccountJournalEntry.create({
      name: `YEV-IMM-${suffix}`,
      date: '2026-11-25',
      journalType: 'general',
      status: 'posted',
    })

    entry.notes = 'Tampered note'
    await assert.rejects(() => entry.save(), PostedJournalImmutableError)

    await assert.rejects(() => entry.delete(), PostedJournalImmutableError)
  })

  test('A3: Posted AccountJournalItem blocks financial mutation/deletion but allows matchingNumber reconciliation', async ({
    assert,
  }) => {
    await generalLedgerService.ensureDefaultAccounts()
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const entry = await AccountJournalEntry.create({
      name: `YEV-ITEM-${suffix}`,
      date: '2026-11-25',
      journalType: 'general',
      status: 'posted',
    })

    const item = await AccountJournalItem.create({
      entryId: entry.id,
      accountId: 1,
      name: 'Receivable line',
      debit: 500,
      credit: 0,
    })

    // Counterpart credit line to keep global trial balance balanced
    await AccountJournalItem.create({
      entryId: entry.id,
      accountId: 1,
      name: 'Counterpart credit line',
      debit: 0,
      credit: 500,
    })

    // Reconciliation matchingNumber update MUST succeed
    item.matchingNumber = `REC-${suffix}`
    await item.save()

    // Financial field mutation MUST fail
    item.debit = 999
    await assert.rejects(() => item.save(), PostedJournalImmutableError)

    // Deletion MUST fail
    await assert.rejects(() => item.delete(), PostedJournalImmutableError)
  })

  test('A4: AccountingLockDate blocks posting journal entries on or before lock date', async ({
    assert,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const contact = await Contact.create({
      name: `Locked Period Customer ${suffix}`,
      isCustomer: true,
    })

    const invoice = await Invoice.create({
      ref: `INV-LOCK-${suffix}`,
      type: 'out_invoice',
      contactId: contact.id,
      invoiceDate: '2026-10-15',
      status: 'posted',
      paymentState: 'not_paid',
      untaxedAmount: 100,
      taxAmount: 20,
      totalAmount: 120,
      amountPaid: 0,
      amountResidual: 120,
    })

    generalLedgerService.setLockDate('2026-10-31')

    await assert.rejects(
      () => generalLedgerService.createJournalFromInvoice(invoice.id),
      AccountingPeriodLockedError
    )
  })

  test('A5: applyCompanyScope isolates Invoice queries across companies', async ({ assert }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const companyA = await Company.create({
      name: `Scope Co A ${suffix}`,
      code: `SCA_${suffix}`,
      isActive: true,
    })
    const companyB = await Company.create({
      name: `Scope Co B ${suffix}`,
      code: `SCB_${suffix}`,
      isActive: true,
    })
    const contact = await Contact.create({ name: `Scope Contact ${suffix}`, isCustomer: true })

    await Invoice.create({
      companyId: companyA.id,
      ref: `INV-A-${suffix}`,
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
    await Invoice.create({
      companyId: companyB.id,
      ref: `INV-B-${suffix}`,
      type: 'out_invoice',
      contactId: contact.id,
      invoiceDate: '2026-11-25',
      status: 'draft',
      paymentState: 'not_paid',
      untaxedAmount: 200,
      taxAmount: 40,
      totalAmount: 240,
      amountPaid: 0,
      amountResidual: 240,
    })

    const scopedA = await applyCompanyScope(Invoice.query(), companyA.id, { strict: true })
    assert.lengthOf(scopedA, 1)
    assert.equal(scopedA[0].ref, `INV-A-${suffix}`)

    const scopedB = await applyCompanyScope(Invoice.query(), companyB.id, { strict: true })
    assert.lengthOf(scopedB, 1)
    assert.equal(scopedB[0].ref, `INV-B-${suffix}`)
  })

  test('A6: Partner supports soft delete via deletedAt without physical removal', async ({
    assert,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const company = await Company.create({
      name: `SoftDel Co ${suffix}`,
      code: `SDC_${suffix}`,
      isActive: true,
    })
    const partner = await Partner.create({
      name: `SoftDel Partner ${suffix}`,
      companyId: company.id,
      isCustomer: true,
      isActive: true,
    })

    partner.deletedAt = DateTime.now()
    await partner.save()

    const activeMatches = await Partner.query().where('id', partner.id).whereNull('deleted_at')
    assert.lengthOf(activeMatches, 0)

    const persisted = await Partner.find(partner.id)
    assert.isNotNull(persisted)
    assert.isNotNull(persisted!.deletedAt)
  })

  test('A7: LicenseManager refuses hardcoded fallback secret in production', async ({ assert }) => {
    const prevNodeEnv = process.env.NODE_ENV
    const prevLicSecret = process.env.ATLAS_LICENSE_SECRET
    const prevAppKey = process.env.APP_KEY

    try {
      process.env.NODE_ENV = 'production'
      delete process.env.ATLAS_LICENSE_SECRET
      delete process.env.APP_KEY

      assert.throws(
        () => new LicenseManager(),
        /ATLAS_LICENSE_SECRET or APP_KEY must be configured/
      )
    } finally {
      process.env.NODE_ENV = prevNodeEnv
      if (prevLicSecret !== undefined) process.env.ATLAS_LICENSE_SECRET = prevLicSecret
      if (prevAppKey !== undefined) process.env.APP_KEY = prevAppKey
    }
  })
})
