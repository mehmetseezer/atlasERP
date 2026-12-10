import ProductCompanyRelease from '../models/product_company_release.ts'
import ProductTemplate from '../models/product_template.ts'

/**
 * SAP Organizational Level / Dynamics 365 Released Products Service.
 * Manages per-company operational release of a Global Product Master.
 */
class ProductReleaseService {
  async listReleases(productId: number) {
    return ProductCompanyRelease.query()
      .where('product_id', productId)
      .preload('company')
      .orderBy('id', 'asc')
  }

  async upsertRelease(
    productId: number,
    companyId: number,
    data: {
      companySku?: string | null
      salesPrice?: number | null
      costPrice?: number | null
      taxRate?: number | null
      costingMethod?: string | null
      canBeSold?: boolean
      canBePurchased?: boolean
      isActive?: boolean
    }
  ): Promise<ProductCompanyRelease> {
    await ProductTemplate.findOrFail(productId)

    const existing = await ProductCompanyRelease.query()
      .where('product_id', productId)
      .where('company_id', companyId)
      .first()

    if (existing) {
      existing.companySku = data.companySku ?? existing.companySku
      existing.salesPrice = data.salesPrice !== undefined ? data.salesPrice : existing.salesPrice
      existing.costPrice = data.costPrice !== undefined ? data.costPrice : existing.costPrice
      existing.taxRate = data.taxRate !== undefined ? data.taxRate : existing.taxRate
      existing.costingMethod = data.costingMethod ?? existing.costingMethod
      if (data.canBeSold !== undefined) existing.canBeSold = data.canBeSold
      if (data.canBePurchased !== undefined) existing.canBePurchased = data.canBePurchased
      if (data.isActive !== undefined) existing.isActive = data.isActive
      await existing.save()
      return existing
    }

    return ProductCompanyRelease.create({
      productId,
      companyId,
      companySku: data.companySku || null,
      salesPrice: data.salesPrice ?? null,
      costPrice: data.costPrice ?? null,
      taxRate: data.taxRate ?? null,
      costingMethod: data.costingMethod || null,
      canBeSold: data.canBeSold ?? true,
      canBePurchased: data.canBePurchased ?? true,
      isActive: data.isActive ?? true,
    })
  }

  async removeRelease(productId: number, releaseId: number): Promise<boolean> {
    const row = await ProductCompanyRelease.query()
      .where('id', releaseId)
      .where('product_id', productId)
      .first()
    if (!row) return false
    await row.delete()
    return true
  }
}

export default new ProductReleaseService()
