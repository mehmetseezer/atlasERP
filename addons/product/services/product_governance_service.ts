import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import ProductTemplate from '../models/product_template.ts'
import ProductRevision from '../models/product_revision.ts'
import ProductChannel from '../models/product_channel.ts'
import ProductLifecycleLog from '../models/product_lifecycle_log.ts'
import ProductSetting from '../models/product_setting.ts'
import stockService from '../../stock/services/stock_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { ProductLifecycleEngine } from '../domain/product_lifecycle_engine.ts'
import {
  ProductDataQualityEngine,
  type ProductDataQualityReport,
} from '../domain/product_data_quality_engine.ts'
import { PRODUCT_LIFECYCLE_DEFINITIONS, type ProductLifecycleStage } from '../domain/constants.ts'

export interface DuplicateCandidate {
  id: number
  name: string
  internalRef: string | null
  barcode: string | null
  matchReason: string
}

class ProductGovernanceService {
  async evaluateProductQuality(productId: number): Promise<ProductDataQualityReport | null> {
    const product = await ProductTemplate.find(productId)
    if (!product) return null

    const [barcodesRes, suppliersRes] = await Promise.all([
      db.from('product_barcodes').where('product_id', productId).count('* as total'),
      db.from('product_supplier_infos').where('product_id', productId).count('* as total'),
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
      barcodesCount: Number(barcodesRes[0]?.total || 0),
      suppliersCount: Number(suppliersRes[0]?.total || 0),
    })
  }

  async findPotentialDuplicates(input: {
    name?: string | null
    internalRef?: string | null
    barcode?: string | null
    excludeId?: number
  }): Promise<DuplicateCandidate[]> {
    const results: DuplicateCandidate[] = []
    const seen = new Set<number>()

    if (input.internalRef && input.internalRef.trim()) {
      const q = ProductTemplate.query().where('internal_ref', input.internalRef.trim())
      if (input.excludeId) q.whereNot('id', input.excludeId)
      const matches = await q.limit(5)
      for (const m of matches) {
        if (!seen.has(m.id)) {
          seen.add(m.id)
          results.push({
            id: m.id,
            name: m.name,
            internalRef: m.internalRef,
            barcode: m.barcode,
            matchReason: `Aynı SKU: ${m.internalRef}`,
          })
        }
      }
    }

    if (input.barcode && input.barcode.trim()) {
      const q = ProductTemplate.query().where('barcode', input.barcode.trim())
      if (input.excludeId) q.whereNot('id', input.excludeId)
      const matches = await q.limit(5)
      for (const m of matches) {
        if (!seen.has(m.id)) {
          seen.add(m.id)
          results.push({
            id: m.id,
            name: m.name,
            internalRef: m.internalRef,
            barcode: m.barcode,
            matchReason: `Aynı Barkod: ${m.barcode}`,
          })
        }
      }
    }

    return results
  }

  async transitionLifecycle(
    productId: number,
    targetStage: ProductLifecycleStage,
    reason: string | null,
    actor: string
  ): Promise<{ success: boolean; error?: string }> {
    const product = await ProductTemplate.find(productId)
    if (!product) return { success: false, error: 'Ürün bulunamadı.' }

    const params = await ProductSetting.getAllParameters()
    const currentStage = product.lifecycleStage || 'active'

    // Enterprise parameter gate: require review/approval before activation
    if (
      params.require_approval_for_active === '1' &&
      targetStage === 'active' &&
      currentStage === 'draft'
    ) {
      return {
        success: false,
        error:
          'Modül ayarları gereği Taslak ürünler doğrudan Aktif yapılamaz. Önce "Onay Bekliyor" aşamasına gönderin.',
      }
    }

    const check = ProductLifecycleEngine.canTransition(currentStage, targetStage, {
      name: product.name,
      price: Number(product.price || 0),
      canBeSold: Boolean(product.canBeSold),
      uomId: product.uomId,
      type: product.type,
    })

    if (!check.allowed) {
      return { success: false, error: check.reason }
    }

    // Quality score gate before activation
    const minQuality = Number(params.min_quality_score_for_active || 0)
    if (targetStage === 'active' && minQuality > 0) {
      const report = await this.evaluateProductQuality(productId)
      if (report && report.overallScore < minQuality) {
        return {
          success: false,
          error: `Aktifleştirme için en az %${minQuality} veri kalitesi skoru gereklidir (mevcut: %${report.overallScore}).`,
        }
      }
    }

    product.lifecycleStage = targetStage
    if (targetStage === 'active') product.status = 'active'
    else if (targetStage === 'draft' || targetStage === 'in_review') product.status = 'draft'
    else product.status = 'inactive'
    await product.save()

    await ProductLifecycleLog.create({
      productId: product.id,
      fromStage: currentStage,
      toStage: targetStage,
      reason,
      changedByName: actor,
    })

    await audit.log({
      module: 'product',
      action: 'PLM Yaşam Döngüsü Geçişi',
      summary: `${product.name}: ${currentStage} → ${targetStage}`,
      details: reason || undefined,
      entityType: 'product',
      entityId: product.id,
    })

    return { success: true }
  }

  async createRevision(
    productId: number,
    payload: {
      revisionCode?: string
      summary: string
      changeReason?: string | null
      effectiveFrom?: string | null
      createdByName?: string
    }
  ): Promise<ProductRevision> {
    const product = await ProductTemplate.findOrFail(productId)
    const params = await ProductSetting.getAllParameters()
    const prefix = params.revision_prefix || 'REV'
    const countRes = await db
      .from('product_revisions')
      .where('product_id', productId)
      .count('* as total')
    const nextNum = Number(countRes[0]?.total || 0) + 1
    const revisionCode = payload.revisionCode || `${prefix}-${nextNum}`

    const snapshot = JSON.stringify({
      name: product.name,
      internalRef: product.internalRef,
      price: product.price,
      cost: product.cost,
      hsCode: product.hsCode,
      weightKg: product.weightKg,
    })

    return ProductRevision.create({
      productId,
      revisionCode,
      summary: payload.summary,
      changeReason: payload.changeReason || null,
      status: 'draft',
      effectiveFrom: payload.effectiveFrom || null,
      snapshotJson: snapshot,
      createdByName: payload.createdByName || 'Sistem',
    })
  }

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

    await ProductRevision.query()
      .where('product_id', productId)
      .where('status', 'approved')
      .update({ status: 'superseded' })

    rev.status = 'approved'
    rev.approvedByName = approverName
    rev.approvedAt = DateTime.now()
    await rev.save()
    return rev
  }

  async saveChannels(productId: number, publishedCodes: string[]): Promise<void> {
    const existing = await ProductChannel.query().where('product_id', productId)
    const existingMap = new Map(existing.map((c) => [c.channelCode, c]))

    for (const row of existing) {
      const shouldBePublished = publishedCodes.includes(row.channelCode)
      if (row.isPublished !== shouldBePublished) {
        row.isPublished = shouldBePublished
        await row.save()
      }
    }

    for (const code of publishedCodes) {
      if (!existingMap.has(code)) {
        await ProductChannel.create({
          productId,
          channelCode: code,
          isPublished: true,
        })
      }
    }
  }

  async getDashboardAnalytics() {
    const [products, stockMap, barcodeRows, supplierRows, pendingRevisions, recentLogs] =
      await Promise.all([
        ProductTemplate.query().preload('category').orderBy('id', 'desc'),
        stockService.getStockOnHandMap(),
        db.from('product_barcodes').select('product_id').count('* as total').groupBy('product_id'),
        db
          .from('product_supplier_infos')
          .select('product_id')
          .count('* as total')
          .groupBy('product_id'),
        ProductRevision.query()
          .where('status', 'draft')
          .preload('product')
          .orderBy('id', 'desc')
          .limit(6),
        ProductLifecycleLog.query().preload('product').orderBy('id', 'desc').limit(8),
      ])

    const barcodeMap = new Map<number, number>(
      barcodeRows.map((r) => [Number(r.product_id), Number(r.total || 0)])
    )
    const supplierMap = new Map<number, number>(
      supplierRows.map((r) => [Number(r.product_id), Number(r.total || 0)])
    )

    let qualitySum = 0
    const lowQualityProducts: Array<{
      id: number
      name: string
      internalRef: string | null
      score: number
      grade: string
      topIssue: string
    }> = []

    for (const p of products) {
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
        barcodesCount: barcodeMap.get(p.id) || 0,
        suppliersCount: supplierMap.get(p.id) || 0,
      })
      qualitySum += report.overallScore
      if (report.overallScore < 75) {
        lowQualityProducts.push({
          id: p.id,
          name: p.name,
          internalRef: p.internalRef,
          score: report.overallScore,
          grade: report.grade,
          topIssue: report.issues[0]?.message || 'Eksik ana veri alanları',
        })
      }
    }

    const avgQualityScore = products.length > 0 ? Math.round(qualitySum / products.length) : 100
    const lowStockCount = products.filter(
      (p) =>
        p.type === 'storable' &&
        Number(p.minStockQty || 0) > 0 &&
        (stockMap.get(p.id) || 0) <= Number(p.minStockQty)
    ).length

    const lifecycleDistribution = Object.values(PRODUCT_LIFECYCLE_DEFINITIONS).map((def) => {
      const count = products.filter((p) => (p.lifecycleStage || 'active') === def.code).length
      return {
        ...def,
        count,
        percent: products.length > 0 ? Math.round((count / products.length) * 100) : 0,
      }
    })

    return {
      totalProducts: products.length,
      activeProducts: products.filter((p) => (p.lifecycleStage || 'active') === 'active').length,
      inReviewCount: products.filter((p) => p.lifecycleStage === 'in_review').length,
      lowStockCount,
      avgQualityScore,
      lowQualityProducts: lowQualityProducts.slice(0, 8),
      lifecycleDistribution,
      pendingRevisions,
      recentLogs,
    }
  }
}

export default new ProductGovernanceService()
