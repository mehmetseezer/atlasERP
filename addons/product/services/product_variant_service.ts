import type ProductTemplate from '../models/product_template.ts'
import ProductVariant from '../models/product_variant.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export interface AddVariantInput {
  combinationName: string
  sku?: string | null
  barcode?: string | null
  priceExtra?: number
  costExtra?: number
  onHand?: number
}

export interface UpdateVariantInput {
  sku?: string | null
  barcode?: string | null
  priceExtra?: number
  costExtra?: number
  onHand?: number
  isActive?: boolean
}

function cartesianProduct(arrays: string[][]): string[][] {
  return arrays.reduce<string[][]>(
    (acc, curr) => acc.flatMap((x) => curr.map((y) => [...x, y])),
    [[]]
  )
}

/**
 * Application service encapsulating ProductVariant generation, creation, update, and deletion.
 */
class ProductVariantService {
  async generateFromAttributes(
    product: ProductTemplate,
    attributeGroups: string[][]
  ): Promise<number> {
    const combinations = cartesianProduct(attributeGroups)
    let createdCount = 0

    for (const combo of combinations) {
      const combinationName = combo.join(' / ')

      const existing = await ProductVariant.query()
        .where('productId', product.id)
        .where('combinationName', combinationName)
        .first()

      if (!existing) {
        const skuSuffix = combo
          .map((c) => c.toLowerCase().replace(/[^a-z0-9]/g, ''))
          .filter(Boolean)
          .join('-')
        const autoSku = `${product.internalRef || 'PRD'}-${skuSuffix}-${Math.floor(100 + Math.random() * 900)}`

        await ProductVariant.create({
          productId: product.id,
          combinationName,
          sku: autoSku,
          barcode: null,
          priceExtra: 0,
          costExtra: 0,
          onHand: 0,
          isActive: true,
        })
        createdCount++
      }
    }

    await audit.log({
      module: 'product',
      action: 'Varyantlar Türetildi',
      summary: `"${product.name}" için ${createdCount} yeni varyant kombinasyonu oluşturuldu.`,
      entityType: 'product',
      entityId: product.id,
    })

    return createdCount
  }

  async addVariant(product: ProductTemplate, input: AddVariantInput): Promise<ProductVariant> {
    const combinationName = input.combinationName.trim()
    if (!combinationName) {
      throw new Error('Varyant kombinasyon adı zorunludur (örn: Kırmızı / XL).')
    }

    const variant = await ProductVariant.create({
      productId: product.id,
      combinationName,
      sku: input.sku?.trim() || null,
      barcode: input.barcode?.trim() || null,
      priceExtra: Number(input.priceExtra) || 0,
      costExtra: Number(input.costExtra) || 0,
      onHand: Math.max(0, Number(input.onHand) || 0),
      isActive: true,
    })

    await audit.log({
      module: 'product',
      action: 'Varyant Eklendi',
      summary: `"${product.name}" için [${combinationName}] varyantı eklendi.`,
      entityType: 'product',
      entityId: product.id,
    })

    return variant
  }

  async updateVariant(variant: ProductVariant, input: UpdateVariantInput): Promise<ProductVariant> {
    if (input.sku !== undefined) {
      variant.sku = input.sku ? input.sku.trim() : null
    }
    if (input.barcode !== undefined) {
      variant.barcode = input.barcode ? input.barcode.trim() : null
    }
    if (input.priceExtra !== undefined) {
      variant.priceExtra = Number(input.priceExtra) || 0
    }
    if (input.costExtra !== undefined) {
      variant.costExtra = Number(input.costExtra) || 0
    }
    if (input.onHand !== undefined) {
      variant.onHand = Math.max(0, Number(input.onHand) || 0)
    }
    if (input.isActive !== undefined) {
      variant.isActive = input.isActive
    }

    await variant.save()

    await audit.log({
      module: 'product',
      action: 'Varyant Güncellendi',
      summary: `[${variant.combinationName}] varyantı güncellendi.`,
      entityType: 'product_variant',
      entityId: variant.id,
    })

    return variant
  }

  async destroyVariant(variant: ProductVariant): Promise<string> {
    const name = variant.combinationName
    const variantId = variant.id
    await variant.delete()

    await audit.log({
      module: 'product',
      action: 'Varyant Silindi',
      summary: `[${name}] varyantı silindi.`,
      entityType: 'product_variant',
      entityId: variantId,
    })

    return name
  }
}

export const productVariantService = new ProductVariantService()
export default productVariantService
