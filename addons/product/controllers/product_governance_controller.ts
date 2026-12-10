import type { HttpContext } from '@adonisjs/core/http'
import ProductTemplate from '../models/product_template.ts'
import ProductRelation from '../models/product_relation.ts'
import ProductRevision from '../models/product_revision.ts'
import ProductSupplierInfo from '../models/product_supplier_info.ts'
import productGovernanceService from '../application/product_governance_service.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'
import { isProductLifecycleStage, isProductRelationType } from '../domain/constants.ts'

export default class ProductGovernanceController {
  async dashboard({ view }: HttpContext) {
    const analytics = await productGovernanceService.getDashboardAnalytics()
    return view.render('product::dashboard', { analytics })
  }

  async revisionsHub({ view, request, response }: HttpContext) {
    const statusFilter = String(request.input('status', 'all') || 'all').trim()
    let query = ProductRevision.query().preload('product').orderBy('id', 'desc')
    if (['draft', 'approved', 'superseded'].includes(statusFilter)) {
      query = query.where('status', statusFilter)
    }

    if (request.input('export') === 'csv') {
      const rows = await query
      return sendCsvExport(
        response,
        'urun-revizyonlari',
        [
          { header: 'Revizyon', value: (r) => r.revisionCode },
          { header: 'Ürün', value: (r) => (r.product ? r.product.name : `#${r.productId}`) },
          { header: 'Özet', value: (r) => r.summary },
          { header: 'Durum', value: (r) => r.status },
          { header: 'Oluşturan', value: (r) => r.createdByName || '' },
          { header: 'Onaylayan', value: (r) => r.approvedByName || '' },
        ],
        rows
      )
    }

    const [paginated, allRevs] = await Promise.all([
      paginateQuery(query, parsePagination(request)),
      ProductRevision.query(),
    ])

    return view.render('product::revisions_hub', {
      revisions: paginated.data,
      pagination: paginated.meta,
      statusFilter,
      stats: {
        total: allRevs.length,
        draft: allRevs.filter((r) => r.status === 'draft').length,
        approved: allRevs.filter((r) => r.status === 'approved').length,
        superseded: allRevs.filter((r) => r.status === 'superseded').length,
      },
    })
  }

  async suppliersCatalog({ view, request, response }: HttpContext) {
    const preferredOnly = request.input('preferred') === '1'
    let query = ProductSupplierInfo.query()
      .preload('product')
      .preload('supplier')
      .orderBy('is_preferred', 'desc')
      .orderBy('id', 'desc')
    if (preferredOnly) query = query.where('is_preferred', true)

    if (request.input('export') === 'csv') {
      const rows = await query
      return sendCsvExport(
        response,
        'tedarikci-kataloglari',
        [
          { header: 'Ürün', value: (s) => (s.product ? s.product.name : `#${s.productId}`) },
          { header: 'Tedarikçi', value: (s) => s.supplierName || '' },
          { header: 'Tedarikçi Kodu', value: (s) => s.supplierProductCode || '' },
          { header: 'Alış Fiyatı', value: (s) => Number(s.price || 0) },
          { header: 'Para Birimi', value: (s) => s.currencyCode || 'TRY' },
          { header: 'MOQ', value: (s) => Number(s.minQty || 1) },
          { header: 'Termin (Gün)', value: (s) => Number(s.leadTimeDays || 0) },
        ],
        rows
      )
    }

    const [paginated, allInfos] = await Promise.all([
      paginateQuery(query, parsePagination(request)),
      ProductSupplierInfo.query(),
    ])

    const avgLeadTime =
      allInfos.length > 0
        ? Math.round(
            allInfos.reduce((sum, i) => sum + Number(i.leadTimeDays || 0), 0) / allInfos.length
          )
        : 0

    return view.render('product::suppliers_catalog', {
      supplierInfos: paginated.data,
      pagination: paginated.meta,
      preferredOnly,
      stats: {
        total: allInfos.length,
        preferred: allInfos.filter((i) => i.isPreferred).length,
        uniqueSuppliers: new Set(allInfos.map((i) => i.supplierName)).size,
        avgLeadTime,
      },
    })
  }

  async transitionLifecycle({ params, request, response, session, auth }: HttpContext) {
    const productId = Number(params.id)
    const targetStage = String(request.input('target_stage', '')).trim()
    if (!isProductLifecycleStage(targetStage)) {
      session.flash('error', 'Geçersiz yaşam döngüsü durumu.')
      return response.redirect(`/product/${productId}`)
    }

    const actor = auth.user?.fullName || auth.user?.email || 'Sistem'
    const res = await productGovernanceService.transitionLifecycle(
      productId,
      targetStage,
      String(request.input('reason', '')).trim() || null,
      actor
    )

    if (!res.success) session.flash('error', res.error || 'Geçiş reddedildi.')
    else session.flash('success', `Yaşam döngüsü "${targetStage}" aşamasına geçirildi.`)
    return response.redirect(`/product/${productId}`)
  }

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
      createdByName: auth.user?.fullName || auth.user?.email || 'Sistem',
    })

    session.flash('success', `"${rev.revisionCode}" revizyonu oluşturuldu.`)
    return response.redirect(`/product/${productId}`)
  }

  async approveRevision({ params, response, session, auth }: HttpContext) {
    const rev = await productGovernanceService.approveRevision(
      Number(params.id),
      Number(params.revId),
      auth.user?.fullName || auth.user?.email || 'Sistem'
    )
    if (!rev) session.flash('error', 'Revizyon bulunamadı.')
    else session.flash('success', `"${rev.revisionCode}" onaylanarak yürürlüğe alındı.`)
    return response.redirect().back()
  }

  async storeRelation({ params, request, response, session }: HttpContext) {
    const productId = Number(params.id)
    const relatedProductId = Number(request.input('related_product_id'))
    const rawType = String(request.input('relation_type', 'alternative')).trim()
    const relationType = isProductRelationType(rawType) ? rawType : 'alternative'

    if (!relatedProductId || relatedProductId === productId) {
      session.flash('error', 'Lütfen farklı bir ilişkili ürün seçin.')
      return response.redirect(`/product/${productId}`)
    }

    await ProductRelation.create({
      productId,
      relatedProductId,
      relationType,
      quantity: Math.max(0.01, Number(request.input('quantity')) || 1),
      isOptional: request.input('is_optional') === '1',
      notes: String(request.input('notes', '')).trim() || null,
    })

    session.flash('success', 'Ürün ilişkisi eklendi.')
    return response.redirect(`/product/${productId}`)
  }

  async destroyRelation({ params, response, session }: HttpContext) {
    const row = await ProductRelation.query()
      .where('id', Number(params.relId))
      .where('product_id', Number(params.id))
      .first()
    if (row) {
      await row.delete()
      session.flash('info', 'Ürün ilişkisi kaldırıldı.')
    }
    return response.redirect(`/product/${params.id}`)
  }

  async saveChannels({ params, request, response, session }: HttpContext) {
    const raw = request.input('channels', [])
    const codes = Array.isArray(raw) ? raw.map(String) : raw ? [String(raw)] : []
    await productGovernanceService.saveChannels(Number(params.id), codes)
    session.flash('success', 'Satış kanalı yayın ayarları kaydedildi.')
    return response.redirect(`/product/${params.id}`)
  }

  async apiSearch({ request, response }: HttpContext) {
    const q = String(request.input('q', '') || '').trim()
    let query = ProductTemplate.query().preload('category').preload('uom').orderBy('id', 'desc')
    if (q) {
      query = query.where((b) => {
        b.whereILike('name', `%${q}%`)
          .orWhereILike('internal_ref', `%${q}%`)
          .orWhereILike('barcode', `%${q}%`)
      })
    }
    const paginated = await paginateQuery(query, parsePagination(request, 25))
    return response.json({
      data: paginated.data.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.internalRef,
        barcode: p.barcode,
        type: p.type,
        price: Number(p.price || 0),
        lifecycleStage: p.lifecycleStage,
      })),
      meta: paginated.meta,
    })
  }

  async apiQuality({ params, response }: HttpContext) {
    const product = await ProductTemplate.find(Number(params.id))
    if (!product) return response.status(404).json({ error: 'Ürün bulunamadı.' })
    const [quality, duplicates] = await Promise.all([
      productGovernanceService.evaluateProductQuality(product.id),
      productGovernanceService.findPotentialDuplicates({
        name: product.name,
        internalRef: product.internalRef,
        barcode: product.barcode,
        excludeId: product.id,
      }),
    ])
    return response.json({ productId: product.id, quality, duplicates })
  }
}
