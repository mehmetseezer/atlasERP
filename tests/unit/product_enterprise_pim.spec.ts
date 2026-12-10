import { test } from '@japa/runner'
import { ProductLifecycleEngine } from '../../addons/product/domain/product_lifecycle_engine.ts'
import {
  validateGs1CheckDigit,
  validateProductBarcode,
} from '../../addons/product/domain/barcode_validator.ts'
import { ProductDataQualityEngine } from '../../addons/product/domain/product_data_quality_engine.ts'

test.group('Enterprise Product Management (PIM / PLM Domain Rules)', () => {
  test('PLM Lifecycle Engine enforces legal state transitions and readiness gates', ({
    assert,
  }) => {
    // Draft -> In Review allowed when product has valid name & price
    const ok = ProductLifecycleEngine.canTransition('draft', 'in_review', {
      name: 'Endüstriyel PLC',
      internalRef: 'PLC-001',
      price: 12500,
      canBeSold: true,
    })
    assert.isTrue(ok.allowed)

    // Draft -> Active blocked if sellable product has 0 price
    const zeroPrice = ProductLifecycleEngine.canTransition('draft', 'active', {
      name: 'Endüstriyel PLC',
      internalRef: 'PLC-001',
      price: 0,
      canBeSold: true,
    })
    assert.isFalse(zeroPrice.allowed)

    // Archived -> Active direct jump blocked (must return to draft first)
    const illegalJump = ProductLifecycleEngine.canTransition('archived', 'active')
    assert.isFalse(illegalJump.allowed)
  })

  test('GS1 Barcode Validator verifies EAN-13, EAN-8, UPC-A check digits accurately', ({
    assert,
  }) => {
    // Valid EAN-13 (4006381333931)
    assert.isTrue(validateGs1CheckDigit('4006381333931').valid)
    // Invalid check digit (last digit changed from 1 to 2)
    assert.isFalse(validateGs1CheckDigit('4006381333932').valid)
    // Valid EAN-8 (96385074)
    assert.isTrue(validateGs1CheckDigit('96385074').valid)
    // Non-GS1 CODE128 allows alphanumeric
    assert.isTrue(validateProductBarcode('ATLAS-SKU-2026', 'CODE128').valid)
  })

  test('Product Data Quality Engine computes deterministic 100% score for complete master data', ({
    assert,
  }) => {
    const full = ProductDataQualityEngine.evaluate({
      name: 'Endüstriyel PLC Kontrol Kartı v2',
      internalRef: 'PLC-V2-001',
      categoryId: 1,
      uomId: 1,
      brand: 'Atlas Automation',
      description: 'DIN ray uyumlu 24V DC endüstriyel kontrol kartı.',
      price: 24500,
      cost: 14000,
      taxRate: 20,
      type: 'storable',
      canBeSold: true,
      canBePurchased: true,
      barcode: '4006381333931',
      hsCode: '8537.10.91',
      weightKg: 0.45,
      barcodesCount: 1,
      suppliersCount: 1,
    })

    assert.equal(full.overallScore, 100)
    assert.equal(full.grade, 'A')
    assert.lengthOf(full.issues, 0)

    const incomplete = ProductDataQualityEngine.evaluate({
      name: 'X',
      internalRef: null,
      categoryId: null,
      uomId: null,
      brand: null,
      description: null,
      price: 0,
      cost: 100,
      taxRate: 20,
      type: 'storable',
      canBeSold: true,
      canBePurchased: true,
      barcode: null,
      hsCode: null,
      weightKg: null,
      barcodesCount: 0,
      suppliersCount: 0,
    })

    assert.isBelow(incomplete.overallScore, 30)
    assert.equal(incomplete.grade, 'D')
    assert.isAbove(incomplete.issues.length, 5)
  })
})
