import type { HttpContext } from '@adonisjs/core/http'
import ProductTemplate from '../models/product_template.ts'
import ProductRelation from '../models/product_relation.ts'
import ProductRevision from '../models/product_revision.ts'
import ProductSupplierInfo from '../models/product_supplier_info.ts'
import productGovernanceService from '../services/product_governance_service.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'
import { isProductLifecycleStage, isProductRelationType } from '../constants.ts'

export default class ProductPimController {
  /**
   * GET /product/dashboard — Enterprise Product Hub Governance & Data Quality Dashboard
   */
  async dashboard({ view }: HttpContext) {
    const analytics = await productGovernanceService.getDashboardAnalytics()
    return view.render('product::dashboard', { analytics })
  }

  /**
   * GET /product/revisions — Global Engineering Revisions Hub (ECM)
   */
  async revisionsHub({ view, request, response }: HttpContext) {
    const statusFilter = String(request.input('status', 'all') || 'all').trim()

    let query = ProductRevision.query().preload('product').orderBy('id', 'desc')
    if (statusFilter !== 'all' && ['draft', 'approved', 'superseded'].includes(statusFilter)) {
      query = query.where('status', statusFilter)
    }

    if (request.input('export') === 'csv') {
      const rows = await query
      return sendCsvExport(
        response,
        'urun-revizyonlari',
        [
          { header: 'Revizyon Kodu', value: (r) => r.revisionCode },
          { header: 'Ürün', value: (r) => (r.product ? r.product.name : `#${r.productId}`) },
          { header: 'SKU', value: (r) => (r.product ? r.product.internalRef || '' : '') },
          { header: 'Özet', value: (r) => r.summary },
          { header: 'Değişiklik Nedeni', value: (r) => r.changeReason || '' },
          { header: 'Durum', value: (r) => r.status },
          { header: 'Yürürlük Tarihi', value: (r) => r.effectiveFrom || '' },
          { header: 'Oluşturan', value: (r) => r.createdByName || '' },
          { header: 'Onaylayan', value: (r) => r.approvedByName || '' },
        ],
        rows
      )
    }

    const [paginated, allRevisions] = await Promise.all([
      paginateQuery(query, parsePagination(request)),
      ProductRevision.query(),
    ])

    const stats = {
      total: allRevisions.length,
      draft: allRevisions.filter((r) => r.status === 'draft').length,
      approved: allRevisions.filter((r) => r.status === 'approved').length,
      superseded: allRevisions.filter((r) => r.status === 'superseded').length,
    }

    return view.render('product::revisions_hub', {
      revisions: paginated.data,
      pagination: paginated.meta,
      stats,
      statusFilter,
    })
  }

  /**
   * GET /product/suppliers — Global Vendor / Supplier Purchasing Info Catalog (SAP MM Style)
   */
  async suppliersCatalog({ view, request, response }: HttpContext) {
    const preferredOnly = request.input('preferred') === '1'

    let query = ProductSupplierInfo.query()
      .preload('product', (pq) => pq.preload('category'))
      .preload('supplier')
      .orderBy('is_preferred', 'desc')
      .orderBy('id', 'desc')

    if (preferredOnly) {
      query = query.where('is_preferred', true)
    }

    if (request.input('export') === 'csv') {
      const rows = await query
      return sendCsvExport(
        response,
        'tedarikci-kataloglari',
        [
          { header: 'Ürün', value: (s) => (s.product ? s.product.name : `#${s.productId}`) },
          { header: 'İç SKU', value: (s) => (s.product ? s.product.internalRef || '' : '') },
          {
            header: 'Tedarikçi',
            value: (s) => s.supplierName || (s.supplier ? s.supplier.name : ''),
          },
          { header: 'Tedarikçi Kodu', value: (s) => s.supplierProductCode || '' },
          { header: 'Alış Fiyatı', value: (s) => Number(s.price || 0) },
          { header: 'Para Birimi', value: (s) => s.currencyCode || 'TRY' },
          { header: 'Min. Sipariş (MOQ)', value: (s) => Number(s.minQty || 1) },
          { header: 'Termin (Gün)', value: (s) => Number(s.leadTimeDays || 0) },
          { header: 'Birincil', value: (s) => (s.isPreferred ? 'Evet' : 'Hayır') },
        ],
        rows
      )
    }

    const [paginated, allInfos] = await Promise.all([
      paginateQuery(query, parsePagination(request)),
      ProductSupplierInfo.query(),
    ])

    const uniqueSuppliers = new Set(allInfos.map((i) => i.supplierId)).size
    const avgLeadTime =
      allInfos.length > 0
        ? Math.round(
            allInfos.reduce((sum, i) => sum + Number(i.leadTimeDays || 0), 0) / allInfos.length
          )
        : 0

    const stats = {
      total: allInfos.length,
      preferred: allInfos.filter((i) => i.isPreferred).length,
      uniqueSuppliers,
      avgLeadTime,
    }

    return view.render('product::suppliers_catalog', {
      supplierInfos: paginated.data,
      pagination: paginated.meta,
      stats,
      preferredOnly,
    })
  }

  /**
   * POST /product/:id/lifecycle — Controlled PLM Lifecycle State Transition
   */
  async transitionLifecycle({ params, request, response, session, auth }: HttpContext) {
    const productId = Number(params.id)
    const rawStage = String(request.input('target_stage', '')).trim()
    if (!isProductLifecycleStage(rawStage)) {
      session.flash('error', 'Geçersiz yaşam döngüsü durumu.')
      return response.redirect(`/product/${productId}`)
    }

    const reason = String(request.input('reason', '')).trim() || null
    const actor = auth.user?.fullName || auth.user?.email || 'Sistem Yöneticisi'

    const result = await productGovernanceService.transitionLifecycle(
      productId,
      rawStage,
      reason,
      actor
    )

    if (!result.success) {
      session.flash('error', result.error || 'Yaşam döngüsü geçişi reddedildi.')
    } else {
      session.flash('success', `Ürün yaşam döngüsü "${rawStage}" aşamasına geçirildi.`)
    }
    return response.redirect(`/product/${productId}`)
  }

  /**
   * POST /product/:id/revisions — Create Engineering Change Revision Snapshot
   */
  async storeRevision({ params, request, response, session, auth }: HttpContext) {
    const productId = Number(params.id)
    const summary = String(request.input('summary', '')).trim()
    if (!summary) {
      session.flash('error', 'Revizyon özeti zorunludur.')
      return response.redirect(`/product/${productId}`)
    }

    const rev = await productGovernanceService.createRevision(productId, {
      revisionCode: String(request.input('revision_code', '')).trim() || undefined,
      summary,
      changeReason: String(request.input('change_reason', '')).trim() || null,
      effectiveFrom: String(request.input('effective_from', '')).trim() || null,
      createdByName: auth.user?.fullName || auth.user?.email || 'Sistem Yöneticisi',
    })

    session.flash('success', `"${rev.revisionCode}" mühendislik revizyonu oluşturuldu.`)
    return response.redirect(`/product/${productId}`)
  }

  /**
   * POST /product/:id/revisions/:revId/approve — Approve & Activate Revision
   */
  async approveRevision({ params, response, session, auth }: HttpContext) {
    const productId = Number(params.id)
    const revId = Number(params.revId)
    const approver = auth.user?.fullName || auth.user?.email || 'Sistem Yöneticisi'
    const approved = await productGovernanceService.approveRevision(productId, revId, approver)

    if (!approved) {
      session.flash('error', 'Revizyon bulunamadı.')
    } else {
      session.flash('success', `"${approved.revisionCode}" onaylanarak yürürlüğe alındı.`)
    }
    return response.redirect(`/product/${productId}`)
  }

  /**
   * POST /product/:id/relations — Add Alternative, Substitute, Spare Part, or Bundle Component
   */
  async storeRelation({ params, request, response, session }: HttpContext) {
    const productId = Number(params.id)
    const relatedProductId = Number(request.input('related_product_id'))
    const rawType = String(request.input('relation_type', 'alternative')).trim()
    const relationType = isProductRelationType(rawType) ? rawType : 'alternative'

    if (!relatedProductId || relatedProductId === productId) {
      session.flash('error', 'Lütfen farklı bir ilişkili ürün seçin.')
      return response.redirect(`/product/${productId}`)
    }

    const exists = await ProductRelation.query()
      .where('product_id', productId)
      .where('related_product_id', relatedProductId)
      .where('relation_type', relationType)
      .first()

    if (exists) {
      session.flash('info', 'Bu ürün ilişkisi zaten tanımlı.')
      return response.redirect(`/product/${productId}`)
    }

    await ProductRelation.create({
      productId,
      relatedProductId,
      relationType,
      quantity: Math.max(0.01, Number(request.input('quantity')) || 1),
      isOptional: request.input('is_optional') === '1' || request.input('is_optional') === 'on',
      notes: String(request.input('notes', '')).trim() || null,
    })

    session.flash('success', 'Ürün ilişkisi eklendi.')
    return response.redirect(`/product/${productId}`)
  }

  /**
   * POST /product/:id/relations/:relId/delete — Remove Product Relation
   */
  async destroyRelation({ params, response, session }: HttpContext) {
    const rel = await ProductRelation.query()
      .where('id', params.relId)
      .where('product_id', params.id)
      .first()
    if (rel) {
      await rel.delete()
      session.flash('info', 'Ürün ilişkisi kaldırıldı.')
    }
    return response.redirect(`/product/${params.id}`)
  }

  /**
   * POST /product/:id/channels — Save Multi-Channel PIM Publication Status
   */
  async saveChannels({ params, request, response, session }: HttpContext) {
    const productId = Number(params.id)
    const raw = request.input('channels', [])
    const publishedCodes = Array.isArray(raw) ? raw.map(String) : raw ? [String(raw)] : []
    await productGovernanceService.saveChannels(productId, publishedCodes)
    session.flash('success', 'Satış kanalı yayın ayarları güncellendi.')
    return response.redirect(`/product/${productId}`)
  }

  /**
   * GET /product/api/v1/search — Versioned Enterprise Product Discovery API (RBAC Protected)
   */
  async apiSearch({ request, response }: HttpContext) {
    const q = String(request.input('q', '') || '').trim()
    const type = String(request.input('type', '') || '').trim()
    const lifecycle = String(request.input('lifecycle', '') || '').trim()

    let query = ProductTemplate.query().preload('category').preload('uom').orderBy('id', 'desc')

    if (q) {
      query = query.where((b) => {
        b.whereILike('name', `%${q}%`)
          .orWhereILike('internal_ref', `%${q}%`)
          .orWhereILike('barcode', `%${q}%`)
          .orWhereILike('brand', `%${q}%`)
      })
    }
    if (type) query = query.where('type', type)
    if (lifecycle) query = query.where('lifecycle_stage', lifecycle)

    const paginated = await paginateQuery(query, parsePagination(request, 25))

    return response.json({
      data: paginated.data.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.internalRef,
        barcode: p.barcode,
        brand: p.brand,
        type: p.type,
        lifecycleStage: p.lifecycleStage,
        status: p.status,
        price: Number(p.price || 0),
        taxRate: Number(p.taxRate ?? 20),
        category: p.category ? p.category.name : null,
        uom: p.uom ? p.uom.name : 'Adet',
      })),
      meta: paginated.meta,
    })
  }

  /**
   * GET /product/api/v1/:id/quality — Product Data Quality + Duplicate Detection API
   */
  async apiQuality({ params, response }: HttpContext) {
    const productId = Number(params.id)
    const product = await ProductTemplate.find(productId)
    if (!product) {
      return response.status(404).json({ error: 'Ürün bulunamadı.' })
    }

    const [quality, duplicates] = await Promise.all([
      productGovernanceService.evaluateProductQuality(productId),
      productGovernanceService.findPotentialDuplicates({
        name: product.name,
        internalRef: product.internalRef,
        barcode: product.barcode,
        excludeId: product.id,
      }),
    ])

    return response.json({
      productId: product.id,
      quality,
      duplicates,
    })
  }
}
