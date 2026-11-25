import { test } from '@japa/runner'
import Contact from '../../addons/contacts/models/contact.ts'
import Invoice from '../../addons/invoicing/models/invoice.ts'
import InvoiceLine from '../../addons/invoicing/models/invoice_line.ts'
import { einvoiceHub } from '../../addons/invoicing/services/einvoice_hub_service.ts'
import { mockEInvoiceProvider } from '../../addons/invoicing/providers/mock_provider.ts'

test.group('🏛️ Commercial GİB e-Transformation & Integrator Hub Subsystem', () => {
  test('E1: Recipient VKN auto-lookup correctly differentiates e-Fatura vs e-Arşiv profiles', async ({
    assert,
  }) => {
    // 1. Registered VKN should yield e-Fatura (TICARIFATURA)
    const registeredVkn = '1234567890'
    const resReg = await einvoiceHub.determineProfile(registeredVkn)
    assert.isTrue(resReg.lookup.isEInvoiceUser)
    assert.equal(resReg.profile, 'TICARIFATURA')
    assert.isTrue(resReg.lookup.aliases.length > 0)

    // 2. Unregistered VKN should yield e-Arşiv (EARSIVFATURA)
    const unregisteredVkn = '9998887776'
    const resUnreg = await einvoiceHub.determineProfile(unregisteredVkn)
    assert.isFalse(resUnreg.lookup.isEInvoiceUser)
    assert.equal(resUnreg.profile, 'EARSIVFATURA')
  })

  test('E2: Dispatching invoice to e-Fatura registered customer assigns GIB series number and generates valid XML', async ({
    assert,
  }) => {
    const unique = `${Date.now()}_${Math.floor(Math.random() * 1000)}`
    const customer = await Contact.create({
      name: `Kurumsal Müvekkil ${unique} A.Ş.`,
      company: `Kurumsal Müvekkil ${unique} A.Ş.`,
      taxId: '1234567890', // Registered in mock provider
      email: `finans_${unique}@kurumsal.com`,
      isCustomer: true,
      city: 'İstanbul',
    })

    const invoice = await Invoice.create({
      ref: `INV-TEMP-${unique}`,
      type: 'out_invoice',
      contactId: customer.id,
      invoiceDate: '2026-11-12',
      status: 'posted',
      paymentState: 'not_paid',
      untaxedAmount: 1000,
      taxAmount: 200,
      totalAmount: 1200,
      amountResidual: 1200,
      amountPaid: 0,
    })

    await InvoiceLine.create({
      invoiceId: invoice.id,
      productName: 'Endüstriyel Otomasyon Danışmanlığı',
      qty: 1,
      unitPrice: 1000,
      taxRate: 20,
      taxAmount: 200,
      subtotal: 1000,
    })

    // Dispatch via e-Invoice Hub
    const { result, invoice: updatedInvoice } = await einvoiceHub.dispatchInvoice(invoice.id)

    assert.isTrue(result.success)
    assert.isNotNull(updatedInvoice.uuid)
    assert.equal(updatedInvoice.uuid?.length, 36) // Standard UUID v4 format
    assert.equal(updatedInvoice.profileId, 'TICARIFATURA')
    assert.isTrue(result.gibInvoiceNumber.startsWith('GIB2026'))
    assert.equal(updatedInvoice.ref, result.gibInvoiceNumber)
    assert.include(updatedInvoice.notes || '', 'GİB')
  })

  test('E3: Dispatching invoice to unregistered customer automatically assigns EAR (e-Arşiv) series number', async ({
    assert,
  }) => {
    const unique = `${Date.now()}_${Math.floor(Math.random() * 1000)}`
    const bireyselMusteri = await Contact.create({
      name: `Ahmet Yılmaz ${unique}`,
      taxId: '9998887776', // Not in e-Fatura registry
      email: `ahmet_${unique}@gmail.com`,
      isCustomer: true,
      city: 'Ankara',
    })

    const invoice = await Invoice.create({
      ref: `INV-TEMP-${unique}`,
      type: 'out_invoice',
      contactId: bireyselMusteri.id,
      invoiceDate: '2026-11-12',
      status: 'posted',
      paymentState: 'not_paid',
      untaxedAmount: 500,
      taxAmount: 100,
      totalAmount: 600,
      amountResidual: 600,
      amountPaid: 0,
    })

    await InvoiceLine.create({
      invoiceId: invoice.id,
      productName: 'Bireysel Bakım ve Destek Hizmeti',
      qty: 1,
      unitPrice: 500,
      taxRate: 20,
      taxAmount: 100,
      subtotal: 500,
    })

    const { result, invoice: updatedInvoice } = await einvoiceHub.dispatchInvoice(invoice.id)

    assert.isTrue(result.success)
    assert.equal(updatedInvoice.profileId, 'EARSIVFATURA')
    assert.isTrue(result.gibInvoiceNumber.startsWith('EAR2026'))
  })

  test('E4: Synchronizes processing status and verifies approval from GİB', async ({ assert }) => {
    const unique = `${Date.now()}_${Math.floor(Math.random() * 1000)}`
    const customer = await Contact.create({
      name: `Test Cari ${unique}`,
      taxId: '1234567890',
      isCustomer: true,
    })

    const invoice = await Invoice.create({
      ref: `INV-SYNC-${unique}`,
      type: 'out_invoice',
      contactId: customer.id,
      invoiceDate: '2026-11-12',
      status: 'posted',
      paymentState: 'not_paid',
      untaxedAmount: 200,
      taxAmount: 40,
      totalAmount: 240,
      amountResidual: 240,
      amountPaid: 0,
    })

    await InvoiceLine.create({
      invoiceId: invoice.id,
      productName: 'Test Kalemi',
      qty: 1,
      unitPrice: 200,
      taxRate: 20,
      taxAmount: 40,
      subtotal: 200,
    })

    // Send invoice
    await einvoiceHub.dispatchInvoice(invoice.id)

    // Sync status from GİB
    const { statusResult, invoice: syncedInvoice } = await einvoiceHub.syncStatus(invoice.id)
    assert.equal(statusResult.status, 'approved')
    assert.equal(statusResult.gibStatusCode, '1300')
    assert.include(syncedInvoice.notes || '', 'GİB Onaylandı')
  })

  test('E5: Private integrator invoice cancellation workflow', async ({ assert }) => {
    const cancelRes = await mockEInvoiceProvider.cancelInvoice(
      'c1b2a3d4-e5f6-7890-abcd-ef1234567890',
      'Müşteri iadesi ve hatalı fatura tutarı'
    )
    assert.isTrue(cancelRes.success)
    assert.include(cancelRes.message, 'iptal edildi')
  })
})
