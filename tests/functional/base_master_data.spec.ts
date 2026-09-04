import { test } from '@japa/runner'
import Company from '../../addons/base/models/company.ts'
import Country from '../../addons/base/models/country.ts'
import Partner from '../../addons/base/models/partner.ts'
import PartnerAddress from '../../addons/base/models/partner_address.ts'
import Sequence from '../../addons/base/models/sequence.ts'
import User from '../../addons/base/models/user.ts'
import { sequenceService } from '../../addons/base/services/sequence_service.ts'
import { partnerService } from '../../addons/base/services/partner_service.ts'
import { policyRegistry } from '../../app/core/security/policy_registry.ts'
import partnerPolicy from '../../addons/base/security/policies/partner_policy.ts'
import { securitySynchronizer } from '../../app/core/security/security_synchronizer.ts'
import basePermissions from '../../addons/base/security/permissions.ts'
import baseRoles from '../../addons/base/security/roles.ts'

test.group('🏛️ Phase 2: Base / Core Domain & Master Data Foundation', (group) => {
  let companyA: Company
  let companyB: Company
  let turkey: Country

  group.setup(async () => {
    policyRegistry.register('base.partner', partnerPolicy)
    await securitySynchronizer.syncPermissions('base', basePermissions)
    await securitySynchronizer.syncRoles('base', baseRoles)
  })

  group.each.setup(async () => {
    const ts = Date.now() + Math.floor(Math.random() * 1000)

    companyA = await Company.create({
      name: `Atlas Sanayi A.Ş._${ts}`,
      code: `CORP_A_${ts}`,
      isActive: true,
    })

    companyB = await Company.create({
      name: `Atlas Dağıtım Ltd._${ts}`,
      code: `CORP_B_${ts}`,
      isActive: true,
    })

    turkey = await Country.firstOrCreate(
      { code: 'TR' },
      { name: 'Türkiye', code: 'TR', phoneCode: '+90', isActive: true }
    )
  })

  test('P2.1: Concurrency-Safe Sequence Generation (Monotonic, Unique, %(year)s Pattern)', async ({ assert }) => {
    const codeKey = `sales.order.test_${Date.now()}`

    // Execute 20 concurrent next() calls
    const promises = Array.from({ length: 20 }, () =>
      sequenceService.next(codeKey, companyA.id)
    )

    const generatedCodes = await Promise.all(promises)

    // Verify all 20 codes are strictly unique
    const uniqueCodes = new Set(generatedCodes)
    assert.equal(uniqueCodes.size, 20)

    // Verify correct padding & prefix format
    const currentYear = new Date().getFullYear().toString()
    for (const code of generatedCodes) {
      assert.isTrue(code.startsWith(`SAL-${currentYear}-`))
      assert.lengthOf(code, `SAL-${currentYear}-`.length + 6)
    }

    // Verify sequence ended at 21
    const seq = await Sequence.query()
      .where('code', codeKey)
      .where('company_id', companyA.id)
      .firstOrFail()

    assert.equal(seq.numberNext, 21)
  })

  test('P2.2: Company-Isolated Sequences (Independent Numbering per Company)', async ({ assert }) => {
    const seqCode = `invoice.seq_${Date.now()}`

    // Generate in Company A
    const codeA1 = await sequenceService.next(seqCode, companyA.id)
    const codeA2 = await sequenceService.next(seqCode, companyA.id)

    // Generate in Company B (starts from 1 independently)
    const codeB1 = await sequenceService.next(seqCode, companyB.id)

    const currentYear = new Date().getFullYear().toString()
    assert.equal(codeA1, `INV-${currentYear}-000001`)
    assert.equal(codeA2, `INV-${currentYear}-000002`)
    assert.equal(codeB1, `INV-${currentYear}-000001`) // Independent counter!
  })

  test('P2.3: Partner & Multi-Address Hierarchy (Invoice vs Delivery Addresses)', async ({ assert }) => {
    // Create Corporate Partner with PartnerService
    const partner = await partnerService.createPartner({
      name: 'Mega Endüstriyel Çelik A.Ş.',
      isCompany: true,
      vat: '1234567890',
      isCustomer: true,
      isSupplier: true,
      companyId: companyA.id,
      address: {
        type: 'invoice',
        title: 'Genel Merkez (Fatura)',
        addressLine1: 'Büyükdere Cad. No:100',
        city: 'İstanbul',
        district: 'Şişli',
        postalCode: '34394',
        countryId: turkey.id,
      },
    })

    assert.isTrue(partner.isCompany)
    assert.isTrue(partner.isCustomer)
    assert.isTrue(partner.isSupplier)

    // Add secondary delivery address
    const deliveryAddress = await partnerService.addAddress(partner.id, {
      type: 'delivery',
      title: 'Gebze Lojistik Deposu',
      addressLine1: 'Organize Sanayi Bölgesi 4. Cadde No:12',
      city: 'Kocaeli',
      district: 'Gebze',
      postalCode: '41400',
      countryId: turkey.id,
      isDefault: true,
    })

    assert.equal(deliveryAddress.type, 'delivery')
    assert.isTrue(deliveryAddress.isDefault)

    // Test helper getters
    const defaultInvoice = await partner.getDefaultInvoiceAddress()
    const defaultDelivery = await partner.getDefaultDeliveryAddress()

    assert.isNotNull(defaultInvoice)
    assert.equal(defaultInvoice?.type, 'invoice')
    assert.include(defaultInvoice?.fullAddress, 'İstanbul')

    assert.isNotNull(defaultDelivery)
    assert.equal(defaultDelivery?.type, 'delivery')
    assert.include(defaultDelivery?.fullAddress, 'Gebze')
  })

  test('P2.4: Country Master Data and Foreign Key Validation', async ({ assert }) => {
    const usa = await Country.firstOrCreate(
      { code: 'US' },
      { name: 'United States', code: 'US', phoneCode: '+1', isActive: true }
    )

    const partner = await Partner.create({
      name: 'Global Tech Corp',
      isCompany: true,
      companyId: null, // Global Partner
    })

    const address = await PartnerAddress.create({
      partnerId: partner.id,
      type: 'contact',
      addressLine1: '100 Silicon Way',
      city: 'San Francisco',
      countryId: usa.id,
      isDefault: true,
    })

    await address.load('country')
    assert.equal(address.country.code, 'US')
    assert.equal(address.country.phoneCode, '+1')
  })

  test('P2.5: PartnerPolicy Two-Tier Record Check and Query Scoping', async ({ assert }) => {
    const user = await User.create({
      fullName: 'Sistem Yoneticisi',
      email: `sysadmin_${Date.now()}@atlas.test`,
      password: 'Secret123!',
      status: 'active',
      defaultCompanyId: companyA.id,
    })

    const partnerA = await Partner.create({
      name: 'Şirket A Özel Müşterisi',
      isCompany: false,
      companyId: companyA.id,
    })

    const partnerB = await Partner.create({
      name: 'Şirket B Özel Müşterisi',
      isCompany: false,
      companyId: companyB.id,
    })

    const globalPartner = await Partner.create({
      name: 'Global Holding Tedarikçisi',
      isCompany: true,
      companyId: null, // Global
    })

    // Record check under Company A context
    assert.isTrue(partnerPolicy.canRead(user, partnerA, { companyId: companyA.id }))
    assert.isFalse(partnerPolicy.canRead(user, partnerB, { companyId: companyA.id }))
    assert.isTrue(partnerPolicy.canRead(user, globalPartner, { companyId: companyA.id }))

    // Query scoping under Company A context
    const scopedQuery = partnerPolicy.scopeReadQuery(Partner.query(), user, { companyId: companyA.id })
    const visiblePartners = await scopedQuery

    const visibleIds = visiblePartners.map((p) => p.id)
    assert.isTrue(visibleIds.includes(partnerA.id))
    assert.isTrue(visibleIds.includes(globalPartner.id))
    assert.isFalse(visibleIds.includes(partnerB.id))
  })

  test('P2.6: Uniqueness Constraints enforce Master Data integrity', async ({ assert }) => {
    // Duplicate Country Code rejected
    await assert.rejects(
      () => Country.create({ name: 'Duplicate Turkey', code: 'TR' })
    )

    // Duplicate Sequence for same (company_id, code) rejected
    const testCode = `seq.unique_${Date.now()}`
    await Sequence.create({
      code: testCode,
      name: 'Initial',
      companyId: companyA.id,
    })

    await assert.rejects(
      () => Sequence.create({ code: testCode, name: 'Duplicate', companyId: companyA.id })
    )
  })
})
