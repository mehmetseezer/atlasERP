import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import ProductTemplate from '../models/product_template.ts'
import ProductRevision from '../models/product_revision.ts'
import ProductLifecycleLog from '../models/product_lifecycle_log.ts'
import ProductBarcode from '../models/product_barcode.ts'
import ProductSupplierInfo from '../models/product_supplier_info.ts'
import ProductChannel from '../models/product_channel.ts'
import stockService from '../../stock/services/stock_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import {
  type ProductLifecycleStage,
  PRODUCT_LIFECYCLE_DEFINITIONS,
  PRODUCT_TYPE_DEFINITIONS,
  PRODUCT_CHANNELS,
  getProductTypeMeta,
  getProductLifecycleMeta,
} from '../constants.ts'
import { ProductLifecycleEngine } from '../domain/product_lifecycle_engine.ts'
import {
  ProductDataQualityEngine,
  type ProductDataQualityReport,
} from '../domain/product_data_quality_engine.ts'

export interface DuplicateCandidate {
  id: number
  name: string
  internalRef: string | null
  barcode: string | null
  matchReason: string
}

export class ProductGovernanceService {
  /**
   * Oracle Product Hub–style deterministic data quality evaluation for a product.
   */
  async evaluateProductQuality(productId: number): Promise<ProductDataQualityReport | null> {
    const product = await ProductTemplate.find(productId)
    if (!product) return null

    const [barcodesRow, suppliersRow] = await Promise.all([
      ProductBarcode.query().where('product_id', productId).count('* as total'),
      ProductSupplierInfo.query().where('product_id', productId).count('* as total'),
    ])

    return ProductDataQualityEngine.evaluate({
      name: product.name,
      internalRef: product.internalRef,
      categoryId: product.categoryId,
      uomId: product.uomId,
      brand: product.brand,
      description: product.description,
      price: Number(product.price || 0),
      cost: Number(product.cost || 0),
      taxRate: Number(product.taxRate ?? 20),
      type: product.type,
      canBeSold: Boolean(product.canBeSold),
      canBePurchased: Boolean(product.canBePurchased),
      barcode: product.barcode,
      gtin: product.gtin,
      hsCode: product.hsCode,
      weightKg: product.weightKg ? Number(product.weightKg) : null,
      barcodesCount: Number(barcodesRow[0]?.$extras?.total ?? 0),
      suppliersCount: Number(suppliersRow[0]?.$extras?.total ?? 0),
    })
  }

  /**
   * Duplicate Detection: finds candidate duplicates by exact SKU, exact barcode, or normalized name overlap.
   */
  async findPotentialDuplicates(params: {
    name?: string | null
    internalRef?: string | null
    barcode?: string | null
    excludeId?: number
  }): Promise<DuplicateCandidate[]> {
    const candidates: DuplicateCandidate[] = []
    const seen = new Set<number>()

    const sku = (params.internalRef || '').trim()
    const barcode = (params.barcode || '').trim()
    const cleanName = (params.name || '').trim().toLowerCase()

    const query = ProductTemplate.query()
    if (params.excludeId) {
      query.whereNot('id', params.excludeId)
    }

    const all = await query.select('id', 'name', 'internal_ref', 'barcode')
    for (const row of all) {
      if (seen.has(row.id)) continue
      if (sku && row.internalRef && row.internalRef.trim().toLowerCase() === sku.toLowerCase()) {
        seen.add(row.id)
        candidates.push({
          id: row.id,
          name: row.name,
          internalRef: row.internalRef,
          barcode: row.barcode,
          matchReason: `Aynı SKU (${sku})`,
        })
        continue
      }
      if (barcode && row.barcode && row.barcode.trim() === barcode) {
        seen.add(row.id)
        candidates.push({
          id: row.id,
          name: row.name,
          internalRef: row.internalRef,
          barcode: row.barcode,
          matchReason: `Aynı Barkod (${barcode})`,
        })
        continue
      }
      if (cleanName.length >= 4 && row.name.trim().toLowerCase() === cleanName) {
        seen.add(row.id)
        candidates.push({
          id: row.id,
          name: row.name,
          internalRef: row.internalRef,
          barcode: row.barcode,
          matchReason: 'Aynı Ürün Adı',
        })
      }
    }

    return candidates
  }

  /**
   * Controlled PLM Lifecycle Transition with Domain Guard + Atomic Audit Log.
   */
  async transitionLifecycle(
    productId: number,
    targetStage: ProductLifecycleStage,
    reason: string | null,
    actorName: string
  ): Promise<{ success: boolean; error?: string; product?: ProductTemplate }> {
    const product = await ProductTemplate.find(productId)
    if (!product) return { success: false, error: 'Ürün bulunamadı.' }

    const currentStage = product.lifecycleStage || 'active'
    const check = ProductLifecycleEngine.canTransition(currentStage, targetStage, {
      name: product.name,
      internalRef: product.internalRef,
      price: Number(product.price || 0),
      canBeSold: Boolean(product.canBeSold),
    })

    if (!check.allowed) {
      return { success: false, error: check.reason }
    }

    const targetMeta = PRODUCT_LIFECYCLE_DEFINITIONS[targetStage]

    await db.transaction(async (trx) => {
      product.useTransaction(trx)
      product.lifecycleStage = targetStage
      product.status = targetMeta.operationalStatus
      await product.save()

      const log = new ProductLifecycleLog()
      log.useTransaction(trx)
      log.productId = product.id
      log.fromStage = currentStage
      log.toStage = targetStage
      log.reason = reason?.trim() || null
      log.actorName = actorName
      await log.save()
    })

    await audit.log({
      module: 'product',
      action: 'Yaşam Döngüsü Değişti',
      summary: `${product.name}: ${currentStage} → ${targetStage}`,
      details: reason || undefined,
      entityType: 'product',
      entityId: product.id,
      author: actorName,
    })

    return { success: true, product }
  }

  /**
   * Dynamics 365 Engineering Change Management: Create immutable product revision snapshot.
   */
  async createRevision(
    productId: number,
    payload: {
      revisionCode?: string
      summary: string
      changeReason?: string | null
      effectiveFrom?: string | null
      createdByName: string
    }
  ): Promise<ProductRevision> {
    const product = await ProductTemplate.findOrFail(productId)
    const countRow = await ProductRevision.query()
      .where('product_id', productId)
      .count('* as total')
    const count = Number(countRow[0]?.$extras?.total ?? 0)
    const autoLetter = String.fromCharCode(65 + (count % 26))
    const revisionCode = payload.revisionCode?.trim() || `Rev ${autoLetter}`

    const snapshot = {
      name: product.name,
      internalRef: product.internalRef,
      type: product.type,
      price: Number(product.price || 0),
      cost: Number(product.cost || 0),
      taxRate: Number(product.taxRate ?? 20),
      hsCode: product.hsCode,
      weightKg: product.weightKg,
      costingMethod: product.costingMethod,
      lifecycleStage: product.lifecycleStage,
    }

    const revision = await ProductRevision.create({
      productId: product.id,
      revisionCode,
      summary: payload.summary.trim(),
      changeReason: payload.changeReason?.trim() || null,
      status: 'draft',
      effectiveFrom: payload.effectiveFrom?.trim() || new Date().toISOString().split('T')[0],
      snapshotJson: JSON.stringify(snapshot),
      createdByName: payload.createdByName,
    })

    await audit.log({
      module: 'product',
      action: 'Revizyon Oluşturuldu',
      summary: `${product.name} — ${revision.revisionCode}: ${revision.summary}`,
      entityType: 'product',
      entityId: product.id,
      author: payload.createdByName,
    })

    return revision
  }

  /**
   * Approve & activate an engineering revision, superseding prior effective revisions.
   */
  async approveRevision(
    productId: number,
    revisionId: number,
    approverName: string
  ): Promise<ProductRevision | null> {
    const rev = await ProductRevision.query()
      .where('id', revisionId)
      .where('product_id', productId)
      .first()
    if (!rev) return null

    await db.transaction(async (trx) => {
      await ProductRevision.query({ client: trx })
        .where('product_id', productId)
        .where('status', 'effective')
        .update({ status: 'superseded', effective_to: new Date().toISOString().split('T')[0] })

      rev.useTransaction(trx)
      rev.status = 'effective'
      rev.approvedByName = approverName
      rev.approvedAt = DateTime.now()
      await rev.save()
    })

    await audit.log({
      module: 'product',
      action: 'Revizyon Onaylandı',
      summary: `Ürün #${productId} — ${rev.revisionCode} yürürlüğe alındı`,
      entityType: 'product',
      entityId: productId,
      author: approverName,
    })

    return rev
  }

  /**
   * Upsert multi-channel publication settings (Akeneo PIM style).
   */
  async saveChannels(productId: number, publishedCodes: string[]): Promise<void> {
    const validSet = new Set(publishedCodes)
    const now = DateTime.now()

    for (const channelCode of Object.keys(PRODUCT_CHANNELS)) {
      const isPublished = validSet.has(channelCode)
      const existing = await ProductChannel.query()
        .where('product_id', productId)
        .where('channel_code', channelCode)
        .first()

      if (existing) {
        existing.isPublished = isPublished
        if (isPublished && !existing.publishedAt) existing.publishedAt = now
        await existing.save()
      } else {
        await ProductChannel.create({
          productId,
          channelCode,
          isPublished,
          publishedAt: isPublished ? now : null,
        })
      }
    }
  }

  /**
   * Real-time Enterprise Product Hub Governance Dashboard Analytics (Zero Mock Data).
   */
  async getDashboardAnalytics() {
    const [products, barcodesAll, suppliersAll, stockMap] = await Promise.all([
      ProductTemplate.query().preload('category').preload('uom').orderBy('id', 'desc'),
      ProductBarcode.query().select('product_id'),
      ProductSupplierInfo.query().select('product_id'),
      stockService.getStockOnHandMap(),
    ])

    const barcodeCounts = new Map<number, number>()
    for (const b of barcodesAll) {
      barcodeCounts.set(b.productId, (barcodeCounts.get(b.productId) || 0) + 1)
    }
    const supplierCounts = new Map<number, number>()
    for (const s of suppliersAll) {
      supplierCounts.set(s.productId, (supplierCounts.get(s.productId) || 0) + 1)
    }

    const typeCounts = new Map<string, number>()
    const lifecycleCounts = new Map<string, number>()
    let totalQualityScore = 0
    let lowStockCount = 0
    let inReviewCount = 0
    let activeCount = 0

    const qualityRows = products.map((p) => {
      const t = p.type || 'storable'
      const lc = p.lifecycleStage || 'active'
      typeCounts.set(t, (typeCounts.get(t) || 0) + 1)
      lifecycleCounts.set(lc, (lifecycleCounts.get(lc) || 0) + 1)
      if (lc === 'active') activeCount += 1
      if (lc === 'in_review') inReviewCount += 1

      if (
        p.type === 'storable' &&
        Number(p.minStockQty || 0) > 0 &&
        (stockMap.get(p.id) || 0) <= Number(p.minStockQty)
      ) {
        lowStockCount += 1
      }

      const report = ProductDataQualityEngine.evaluate({
        name: p.name,
        internalRef: p.internalRef,
        categoryId: p.categoryId,
        uomId: p.uomId,
        brand: p.brand,
        description: p.description,
        price: Number(p.price || 0),
        cost: Number(p.cost || 0),
        taxRate: Number(p.taxRate ?? 20),
        type: p.type,
        canBeSold: Boolean(p.canBeSold),
        canBePurchased: Boolean(p.canBePurchased),
        barcode: p.barcode,
        gtin: p.gtin,
        hsCode: p.hsCode,
        weightKg: p.weightKg ? Number(p.weightKg) : null,
        barcodesCount: barcodeCounts.get(p.id) || 0,
        suppliersCount: supplierCounts.get(p.id) || 0,
      })

      totalQualityScore += report.overallScore

      return {
        id: p.id,
        name: p.name,
        internalRef: p.internalRef,
        category: p.category ? p.category.name : 'Kategorisiz',
        typeLabel: getProductTypeMeta(p.type).label,
        lifecycleMeta: getProductLifecycleMeta(lc),
        quality: report,
      }
    })

    const totalProducts = products.length
    const avgQualityScore = totalProducts > 0 ? Math.round(totalQualityScore / totalProducts) : 0
    const needsAttention = qualityRows
      .filter((r) => r.quality.overallScore < 85)
      .sort((a, b) => a.quality.overallScore - b.quality.overallScore)

    const byType = Array.from(typeCounts.entries()).map(([code, count]) => ({
      code,
      label: getProductTypeMeta(code).label,
      count,
      pct: totalProducts > 0 ? Math.round((count / totalProducts) * 100) : 0,
    }))

    const byLifecycle = Object.keys(PRODUCT_LIFECYCLE_DEFINITIONS)
      .map((code) => ({
        code,
        meta: getProductLifecycleMeta(code),
        count: lifecycleCounts.get(code) || 0,
        pct:
          totalProducts > 0
            ? Math.round(((lifecycleCounts.get(code) || 0) / totalProducts) * 100)
            : 0,
      }))
      .filter((x) => x.count > 0)

    return {
      summary: {
        totalProducts,
        activeCount,
        inReviewCount,
        lowStockCount,
        avgQualityScore,
        incompleteCount: needsAttention.length,
      },
      byType,
      byLifecycle,
      qualityRows: qualityRows.sort((a, b) => a.quality.overallScore - b.quality.overallScore),
      typeDefinitionsCount: Object.keys(PRODUCT_TYPE_DEFINITIONS).length,
    }
  }
}

const productGovernanceService = new ProductGovernanceService()
export default productGovernanceService
