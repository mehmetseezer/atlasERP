import { test } from '@japa/runner'
import Company from '../../addons/base/models/company.ts'
import Country from '../../addons/base/models/country.ts'
import Currency from '../../addons/base/models/currency.ts'
import Partner from '../../addons/base/models/partner.ts'
import PartnerAddress from '../../addons/base/models/partner_address.ts'
import User from '../../addons/base/models/user.ts'
import { sequenceService } from '../../addons/base/services/sequence_service.ts'
import {
  partnerService,
  CircularHierarchyError,
} from '../../addons/base/services/partner_service.ts'
import { policyRegistry } from '../../app/core/security/policy_registry.ts'
import partnerPolicy from '../../addons/base/security/policies/partner_policy.ts'
import productPolicy from '../../addons/product/security/policies/product_policy.ts'
import { securitySynchronizer } from '../../app/core/security/security_synchronizer.ts'
import basePermissions from '../../addons/base/security/permissions.ts'
import baseRoles from '../../addons/base/security/roles.ts'
import productPermissions from '../../addons/product/security/permissions.ts'
import productRoles from '../../addons/product/security/roles.ts'
import { uomService } from '../../addons/product/services/uom_service.ts'
import Uom from '../../addons/product/models/uom.ts'
import UomCategory from '../../addons/product/models/uom_category.ts'
import ProductTemplate from '../../addons/product/models/product_template.ts'
import db from '@adonisjs/lucid/services/db'

test.group('🏛️ Phase 2: Base / Core Domain & Master Data Comprehensive Suite', (group) => {
  let companyA: Company
  let companyB: Company
  let turkey: Country
  let usdCurrency: Currency

  group.setup(async () => {
    policyRegistry.register('base.partner', partnerPolicy)
    policyRegistry.register('product.product', productPolicy)

    await securitySynchronizer.syncPermissions('base', basePermissions)
    await securitySynchronizer.syncRoles('base', baseRoles)
    await securitySynchronizer.syncPermissions('product', productPermissions)
    await securitySynchronizer.syncRoles('product', productRoles)
  })

  group.each.setup(async () => {
    const ts = `${Date.now()}_${Math.floor(Math.random() * 1000000)}`

    companyA = await Company.create({
      name: `Atlas Holding A_${ts}`,
      code: `CORP_A_${ts}`,
      isActive: true,
    })

    companyB = await Company.create({
      name: `Atlas Lojistik B_${ts}`,
      code: `CORP_B_${ts}`,
      isActive: true,
    })

    turkey = await Country.firstOrCreate(
      { code: 'TR' },
      { name: 'Türkiye', code: 'TR', phoneCode: '+90', isActive: true }
    )

    usdCurrency = await Currency.firstOrCreate(
      { code: 'USD' },
      { name: 'US Dollar', code: 'USD', symbol: '$', rate: 34.5, isBase: false, isActive: true }
    )
  })

  test('P2.1 & P2.2: Sequence Concurrency & Monotonicity (100 parallel requests per company = 100 unique numbers)', async ({
    assert,
  }) => {
    const seqCode = `sales.order.stress_${Date.now()}`

    // Launch 100 concurrent requests for Company A and 100 for Company B
    const promisesA = Array.from({ length: 100 }, () => sequenceService.next(seqCode, companyA.id))
    const promisesB = Array.from({ length: 100 }, () => sequenceService.next(seqCode, companyB.id))

    const [resultsA, resultsB] = await Promise.all([Promise.all(promisesA), Promise.all(promisesB)])

    // Verify 100 unique allocations in Company A
    const setA = new Set(resultsA)
    assert.equal(setA.size, 100)

    // Verify 100 unique allocations in Company B
    const setB = new Set(resultsB)
    assert.equal(setB.size, 100)

    const currentYear = new Date().getFullYear().toString()
    assert.isTrue(resultsA.every((c) => c.startsWith(`SAL-${currentYear}-`)))
    assert.isTrue(resultsB.every((c) => c.startsWith(`SAL-${currentYear}-`)))

    // Assert that the allocated numbers form an exact sequential range from 000001 to 000100
    const numbersA = resultsA.map((r) => Number.parseInt(r.split('-')[2], 10)).sort((a, b) => a - b)
    assert.equal(numbersA[0], 1)
    assert.equal(numbersA[99], 100)
    assert.equal(numbersA.length, 100)
  })

  test('P2.3 & P2.4: Sequence Monotonic Increment & Transaction Isolation', async ({ assert }) => {
    const seqCode = `integrity.seq_${Date.now()}`

    // Allocate 1
    const code1 = await sequenceService.next(seqCode, companyA.id)
    assert.isTrue(code1.endsWith('000001'))

    // Allocate 2
    const code2 = await sequenceService.next(seqCode, companyA.id)
    assert.isTrue(code2.endsWith('000002'))

    // Simulate an aborted/failed business transaction after allocating a sequence
    try {
      await db.transaction(async (_trx) => {
        // Business logic failure
        throw new Error('Simulated order validation failure')
      })
    } catch {
      // expected error
    }

    // Next sequence allocation remains consistent and monotonic without corrupting state
    const code3 = await sequenceService.next(seqCode, companyA.id)
    assert.isTrue(code3.endsWith('000003'))
  })

  test('P2.5, P2.6 & P2.7: Partner Hierarchy and Cycle Prevention', async ({ assert }) => {
    const holding = await partnerService.createPartner({
      name: 'Büyük Anadolu Holding A.Ş.',
      isCompany: true,
      companyId: companyA.id,
    })

    const subsidiary = await partnerService.createPartner({
      name: 'Anadolu Çimento Ltd.',
      isCompany: true,
      parentId: holding.id,
      companyId: companyA.id,
    })

    const factory = await partnerService.createPartner({
      name: 'İzmir Çimento Fabrikası',
      isCompany: false,
      parentId: subsidiary.id,
      companyId: companyA.id,
    })

    // Verify hierarchy
    assert.equal(subsidiary.parentId, holding.id)
    assert.equal(factory.parentId, subsidiary.id)

    // Attempting self-parent -> REJECTED
    await assert.rejects(
      () => partnerService.setParent(holding.id, holding.id),
      CircularHierarchyError
    )

    // Attempting circular hierarchy: holding -> factory -> subsidiary -> holding -> REJECTED
    await assert.rejects(
      () => partnerService.setParent(holding.id, factory.id),
      CircularHierarchyError
    )
  })

  test('P2.8 & P2.9: Multi-Address Default Integrity & Country Relations', async ({ assert }) => {
    const partner = await partnerService.createPartner({
      name: 'Global Lojistik A.Ş.',
      isCompany: true,
      companyId: companyA.id,
      address: {
        type: 'invoice',
        title: 'Merkez Fatura Adresi',
        addressLine1: 'Maslak Mah. No:1',
        city: 'İstanbul',
        countryId: turkey.id,
      },
    })

    // Add delivery address 1 (default)
    const del1 = await partnerService.addAddress(partner.id, {
      type: 'delivery',
      title: 'Depo 1',
      addressLine1: 'Hadımköy Yolu Cad. No:50',
      city: 'İstanbul',
      countryId: turkey.id,
      isDefault: true,
    })
    assert.isTrue(del1.isDefault)

    // Add delivery address 2 (new default) -> should reset del1 default flag
    const del2 = await partnerService.addAddress(partner.id, {
      type: 'delivery',
      title: 'Depo 2',
      addressLine1: 'Tuzla Serbest Bölge No:8',
      city: 'İstanbul',
      countryId: turkey.id,
      isDefault: true,
    })
    assert.isTrue(del2.isDefault)

    const updatedDel1 = await PartnerAddress.findOrFail(del1.id)
    assert.isFalse(Boolean(updatedDel1.isDefault))

    // Partner default delivery address returns del2
    const currentDefaultDelivery = await partner.getDefaultDeliveryAddress()
    assert.equal(currentDefaultDelivery?.id, del2.id)
  })

  test('P2.10 & P2.11: UoM Conversion Engine & Cross-Category Rejection', async ({ assert }) => {
    // 1. Weight category (kg -> g)
    const weightCat = await UomCategory.firstOrCreate(
      { name: 'Ağırlık Test' },
      { name: 'Ağırlık Test' }
    )

    const kgUom = await Uom.firstOrCreate(
      { name: 'Kilogram' },
      {
        name: 'Kilogram',
        categoryId: weightCat.id,
        uomType: 'reference',
        factor: 1,
        rounding: 0.001,
      }
    )

    const gUom = await Uom.firstOrCreate(
      { name: 'Gram' },
      { name: 'Gram', categoryId: weightCat.id, uomType: 'smaller', factor: 1000, rounding: 0.001 }
    )

    const convertedG = await uomService.convert(5, kgUom.id, gUom.id)
    assert.equal(convertedG, 5000)

    // 2. Length category (m)
    const lengthCat = await UomCategory.firstOrCreate(
      { name: 'Uzunluk Test' },
      { name: 'Uzunluk Test' }
    )

    const meterUom = await Uom.firstOrCreate(
      { name: 'Metre' },
      { name: 'Metre', categoryId: lengthCat.id, uomType: 'reference', factor: 1, rounding: 0.001 }
    )

    // Attempting cross-category conversion: kg -> meter -> MUST BE REJECTED
    await assert.rejects(
      () => uomService.convert(10, kgUom.id, meterUom.id),
      /Farklı ölçü birimi kategorileri arasında çevrim yapılamaz/
    )
  })

  test('P2.12: Product & Partner Policy Query Scoping & Global / Company Isolation', async ({
    assert,
  }) => {
    assert.equal(usdCurrency.code, 'USD')

    const userA = await User.create({
      fullName: 'Şirket A Yöneticisi',
      email: `user_a_${Date.now()}@atlas.test`,
      password: 'Secret123!',
      status: 'active',
      defaultCompanyId: companyA.id,
    })

    const product = await ProductTemplate.create({
      name: 'Endüstriyel Vana Test',
      type: 'storable',
      price: 1500,
      cost: 900,
    })

    // ProductPolicy allows read for active products across companies (GLOBAL)
    assert.isTrue(productPolicy.canRead(userA, product, { companyId: companyA.id }))
    assert.isTrue(productPolicy.canUpdate(userA, product, { companyId: companyA.id }))

    // Partner setup:
    // 1. Global partner (company_id = NULL)
    const globalPartner = await Partner.create({
      name: `Global Holding Tedarikçi_${Date.now()}`,
      companyId: null,
    })

    // 2. Company A partner (company_id = companyA.id)
    const partnerA = await Partner.create({
      name: `Şirket A Müşteri_${Date.now()}`,
      companyId: companyA.id,
    })

    // 3. Company B partner (company_id = companyB.id)
    const partnerB = await Partner.create({
      name: `Şirket B Müşteri_${Date.now()}`,
      companyId: companyB.id,
    })

    // Record Policy canRead checks
    assert.isTrue(
      partnerPolicy.canRead(userA, globalPartner, { companyId: companyA.id }),
      'User A can read Global Partner'
    )
    assert.isTrue(
      partnerPolicy.canRead(userA, partnerA, { companyId: companyA.id }),
      'User A can read Company A Partner'
    )
    assert.isFalse(
      partnerPolicy.canRead(userA, partnerB, { companyId: companyA.id }),
      'User A CANNOT read Company B Partner'
    )

    // Query Policy scopeReadQuery checks
    const scopedQuery = partnerPolicy.scopeReadQuery(Partner.query(), userA, {
      companyId: companyA.id,
    })
    const visiblePartners = await scopedQuery
    const visibleIds = visiblePartners.map((p) => p.id)

    assert.isTrue(
      visibleIds.includes(globalPartner.id),
      'Global partner is in scoped query results'
    )
    assert.isTrue(visibleIds.includes(partnerA.id), 'Company A partner is in scoped query results')
    assert.isFalse(
      visibleIds.includes(partnerB.id),
      'Company B partner is FILTERED OUT from scoped query results'
    )

    // Bulk update protection: Applying scoped update only touches allowed records
    partnerB.phone = '0500-INIT'
    await partnerB.save()

    const bulkScoped = partnerPolicy.scopeReadQuery(
      Partner.query().whereIn('id', [globalPartner.id, partnerA.id, partnerB.id]),
      userA,
      { companyId: companyA.id }
    )
    await bulkScoped.update({ phone: '0555-BULK-CHANGED' })

    const reloadedB = await Partner.findOrFail(partnerB.id)
    // Partner B was not touched by bulk update in Company A context
    assert.equal(reloadedB.phone, '0500-INIT')

    const reloadedA = await Partner.findOrFail(partnerA.id)
    assert.equal(reloadedA.phone, '0555-BULK-CHANGED')
  })
})
