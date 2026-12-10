import type { HttpContext } from '@adonisjs/core/http'
import ProductTemplate from '../models/product_template.ts'
import ProductRelation from '../models/product_relation.ts'
import productGovernanceService from '../services/product_governance_service.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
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
