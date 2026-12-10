import type ProductTemplate from '../models/product_template.ts'
import ProductVariant from '../models/product_variant.ts'
import ProductSetting from '../models/product_setting.ts'

class ProductVariantService {
  async generateFromAttributes(
    product: ProductTemplate,
    attributeGroups: string[][]
  ): Promise<number> {
    const params = await ProductSetting.getAllParameters()
    const maxCap = Math.max(10, Number(params.max_variant_combinations || 100))

    let combinations: string[][] = [[]]
    for (const group of attributeGroups) {
      const next: string[][] = []
      for (const prefix of combinations) {
        for (const value of group) {
          next.push([...prefix, value])
          if (next.length > maxCap) {
            throw new Error(
              `Kombinasyon sayısı güvenlik sınırını (${maxCap}) aşıyor. Lütfen daha az boyut seçin veya Ayarlar'dan limiti artırın.`
            )
          }
        }
      }
      combinations = next
    }

    const existing = await ProductVariant.query().where('product_id', product.id)
    const existingNames = new Set(existing.map((v) => v.combinationName.toLowerCase()))

    let created = 0
    const baseSku = product.internalRef || `PRD-${product.id}`
    let seq = existing.length + 1

    for (const combo of combinations) {
      const name = combo.join(' / ')
      if (existingNames.has(name.toLowerCase())) continue

      await ProductVariant.create({
        productId: product.id,
        combinationName: name,
        sku: `${baseSku}-V${String(seq).padStart(2, '0')}`,
        priceExtra: 0,
        costExtra: 0,
        onHand: 0,
        isActive: true,
      })
      existingNames.add(name.toLowerCase())
      seq++
      created++
    }

    return created
  }

  async addVariant(
    product: ProductTemplate,
    data: {
      combinationName: string
      sku?: string | null
      barcode?: string | null
      priceExtra?: number
      costExtra?: number
      onHand?: number
    }
  ): Promise<ProductVariant> {
    const combinationName = data.combinationName.trim()
    if (!combinationName) {
      throw new Error('Varyant kombinasyon adı zorunludur.')
    }

    return ProductVariant.create({
      productId: product.id,
      combinationName,
      sku: data.sku?.trim() || null,
      barcode: data.barcode?.trim() || null,
      priceExtra: Number(data.priceExtra || 0),
      costExtra: Number(data.costExtra || 0),
      onHand: Math.max(0, Number(data.onHand || 0)),
      isActive: true,
    })
  }

  async updateVariant(
    variant: ProductVariant,
    data: {
      sku?: string | null
      barcode?: string | null
      priceExtra?: number
      costExtra?: number
      onHand?: number
      isActive?: boolean
    }
  ): Promise<ProductVariant> {
    if (data.sku !== undefined) variant.sku = data.sku
    if (data.barcode !== undefined) variant.barcode = data.barcode
    if (data.priceExtra !== undefined) variant.priceExtra = data.priceExtra
    if (data.costExtra !== undefined) variant.costExtra = data.costExtra
    if (data.onHand !== undefined) variant.onHand = data.onHand
    if (data.isActive !== undefined) variant.isActive = data.isActive
    await variant.save()
    return variant
  }

  async destroyVariant(variant: ProductVariant): Promise<string> {
    const name = variant.combinationName
    await variant.delete()
    return name
  }
}

export default new ProductVariantService()
