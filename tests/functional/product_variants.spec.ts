import { test } from '@japa/runner'
import ProductTemplate from '../../addons/product/models/product_template.ts'
import ProductVariant from '../../addons/product/models/product_variant.ts'

test.group('Product Variants & Attributes Workflow', () => {
  test('creates product and generates variants with price extra and sku', async ({ assert }) => {
    // 1. Create a test product template
    const product = await ProductTemplate.create({
      name: 'Test T-Shirt',
      price: 250,
      cost: 100,
      status: 'active',
      type: 'storable',
      internalRef: 'TSHIRT-01',
      canBeSold: true,
      canBePurchased: true,
    })

    // 2. Generate variants for this product
    const variantBlackM = await ProductVariant.create({
      productId: product.id,
      combinationName: 'Siyah / M',
      sku: 'TSHIRT-01-BLK-M',
      barcode: '8690001001',
      priceExtra: 0,
      costExtra: 0,
      onHand: 15,
      isActive: true,
    })

    const variantBlackXL = await ProductVariant.create({
      productId: product.id,
      combinationName: 'Siyah / XL',
      sku: 'TSHIRT-01-BLK-XL',
      barcode: '8690001002',
      priceExtra: 50,
      costExtra: 20,
      onHand: 10,
      isActive: true,
    })

    assert.equal(variantBlackM.combinationName, 'Siyah / M')
    assert.equal(Number(variantBlackM.priceExtra), 0)
    assert.equal(variantBlackXL.combinationName, 'Siyah / XL')
    assert.equal(Number(variantBlackXL.priceExtra), 50)

    // 3. Query variants for product
    const productVariants = await ProductVariant.query().where('productId', product.id)
    assert.equal(productVariants.length, 2)

    // 4. Update variant barcode & price extra
    variantBlackM.priceExtra = 25
    variantBlackM.barcode = '8690009999'
    await variantBlackM.save()

    const refreshed = await ProductVariant.findOrFail(variantBlackM.id)
    assert.equal(Number(refreshed.priceExtra), 25)
    assert.equal(refreshed.barcode, '8690009999')

    // 5. Delete variant
    await variantBlackXL.delete()
    const remaining = await ProductVariant.query().where('productId', product.id)
    assert.equal(remaining.length, 1)

    // Clean up
    await variantBlackM.delete()
    await product.delete()
  })
})
