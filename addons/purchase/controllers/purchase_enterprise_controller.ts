import type { HttpContext } from '@adonisjs/core/http'
import Contact from '../../contacts/models/contact.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import PurchaseOrder from '../models/purchase_order.ts'
import PurchaseRequisition from '../models/purchase_requisition.ts'
import PurchaseRfq from '../models/purchase_rfq.ts'
import PurchaseAgreement from '../models/purchase_agreement.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { ProcurementEngine } from '../domain/procurement_engine.ts'
import purchaseService from '../services/purchase_service.ts'
import purchaseEnterpriseService from '../services/purchase_enterprise_service.ts'

export default class PurchaseEnterpriseController {
  /**
   * Executive Procure-to-Pay Overview (/purchase/overview)
   */
  async overview({ view }: HttpContext) {
    const [stats, recentOrders, openPrs, openRfqs, activeAgreements] = await Promise.all([
      purchaseService.calculateStats(),
      PurchaseOrder.query().preload('supplier').orderBy('created_at', 'desc').limit(8),
      PurchaseRequisition.query()
        .whereIn('status', ['draft', 'submitted', 'approved'])
        .orderBy('created_at', 'desc'),
      PurchaseRfq.query()
        .preload('bids')
        .whereIn('status', ['open', 'comparing'])
        .orderBy('created_at', 'desc'),
      PurchaseAgreement.query()
        .preload('supplier')
        .where('status', 'active')
        .orderBy('end_date', 'asc'),
    ])

    const allConfirmed = await PurchaseOrder.query().where('status', 'confirmed').preload('lines')

    let varianceCount = 0
    for (const po of allConfirmed) {
      const m = ProcurementEngine.evaluateThreeWayMatch(
        po.lines.map((l) => ({
          productName: l.productName,
          qtyOrdered: Number(l.qty || 0),
          qtyReceived: Number(l.qtyReceived || 0),
          qtyBilled: Number(l.qtyBilled || 0),
          unitPrice: Number(l.unitPrice || 0),
        }))
      )
      if (m.status === 'variance') varianceCount++
    }

    return view.render('purchase::overview', {
      stats,
      kpis: {
        openPrCount: openPrs.length,
        openRfqCount: openRfqs.length,
        activeAgreementCount: activeAgreements.length,
        varianceCount,
      },
      recentOrders,
      openPrs: openPrs.slice(0, 5),
      activeAgreements: activeAgreements.slice(0, 5),
    })
  }

  /**
   * Purchase Requisitions — PR (/purchase/requisitions)
   */
  async requisitions({ view, request }: HttpContext) {
    const statusFilter = request.input('status', 'all')
    let query = PurchaseRequisition.query().preload('lines').orderBy('created_at', 'desc')
    if (statusFilter !== 'all') {
      query = query.where('status', statusFilter)
    }

    const [requisitions, allPrs, suppliers, products] = await Promise.all([
      query,
      PurchaseRequisition.query(),
      Contact.query().where('is_supplier', true).orderBy('name', 'asc'),
      ProductTemplate.query().where('can_be_purchased', true).orderBy('name', 'asc').limit(200),
    ])

    const counts = {
      all: allPrs.length,
      submitted: allPrs.filter((p) => p.status === 'submitted').length,
      approved: allPrs.filter((p) => p.status === 'approved').length,
      converted: allPrs.filter((p) => p.status === 'converted').length,
    }

    return view.render('purchase::requisitions', {
      requisitions,
      counts,
      statusFilter,
      suppliers,
      products,
    })
  }

  async createRequisition({ view }: HttpContext) {
    const products = await ProductTemplate.query()
      .where('can_be_purchased', true)
      .orderBy('name', 'asc')
      .limit(250)
    return view.render('purchase::requisition_form', {
      isNew: true,
      requisition: null,
      products,
      suppliers: [],
    })
  }

  async showRequisition({ view, params, response, session }: HttpContext) {
    const [requisition, suppliers] = await Promise.all([
      PurchaseRequisition.query().where('id', params.id).preload('lines').first(),
      Contact.query().where('is_supplier', true).orderBy('name', 'asc'),
    ])
    if (!requisition) {
      session.flash('error', 'Satın alma talebi bulunamadı.')
      return response.redirect('/purchase/requisitions')
    }
    return view.render('purchase::requisition_form', {
      isNew: false,
      requisition,
      products: [],
      suppliers,
    })
  }

  async storeRequisition({ request, response, session, auth }: HttpContext) {
    const title = String(request.input('title') || '').trim()
    if (!title) {
      session.flash('error', 'Talep başlığı zorunludur.')
      return response.redirect().back()
    }

    const toArr = (v: unknown) => (Array.isArray(v) ? v : v !== undefined && v !== null ? [v] : [])
    const pids = toArr(request.input('product_id'))
    const pnames = toArr(request.input('product_name'))
    const qtys = toArr(request.input('qty'))
    const prices = toArr(request.input('estimated_unit_price'))

    const prodIds = pids.map(Number).filter((n) => n > 0)
    const prods = prodIds.length > 0 ? await ProductTemplate.query().whereIn('id', prodIds) : []
    const prodMap = new Map(prods.map((p) => [p.id, p]))

    const lines = qtys
      .map((q, idx) => {
        const pid = Number(pids[idx] || 0) || null
        const prod = pid ? prodMap.get(pid) : null
        const name = String(pnames[idx] || '').trim() || prod?.name || ''
        const price = Number(prices[idx] || 0) || Number(prod?.cost || prod?.price || 0)
        return {
          productId: pid,
          productName: name,
          qty: Number(q || 1),
          estimatedUnitPrice: price,
        }
      })
      .filter((l) => l.productName && l.qty > 0)

    const pr = await purchaseEnterpriseService.createRequisition({
      title,
      department: request.input('department'),
      requesterName: request.input('requester_name') || auth?.user?.fullName || 'Kullanıcı',
      neededByDate: request.input('needed_by_date'),
      priority: request.input('priority') || 'normal',
      notes: request.input('notes'),
      lines:
        lines.length > 0
          ? lines
          : [{ productId: null, productName: title, qty: 1, estimatedUnitPrice: 0 }],
    })

    await audit.log({
      module: 'purchase',
      action: 'Satın Alma Talebi Oluşturuldu',
      summary: `${pr.ref} — ${pr.title}`,
      entityType: 'purchase_requisition',
      entityId: pr.id,
    })

    session.flash('success', `${pr.ref} satın alma talebi oluşturuldu.`)
    return response.redirect(`/purchase/requisitions/${pr.id}`)
  }

  async approveRequisition({ params, response, session }: HttpContext) {
    const pr = await PurchaseRequisition.find(params.id)
    if (pr && pr.status !== 'converted') {
      pr.status = 'approved'
      await pr.save()
      session.flash(
        'success',
        `${pr.ref} talebi onaylandı. Artık tek tıkla Satın Alma Siparişine dönüştürebilirsiniz.`
      )
    }
    return response.redirect('/purchase/requisitions')
  }

  async convertRequisition({ params, request, response, session }: HttpContext) {
    const supplierId = Number(request.input('supplier_id'))
    if (!supplierId) {
      session.flash('error', 'Siparişe dönüştürmek için bir tedarikçi seçin.')
      return response.redirect('/purchase/requisitions')
    }
    const po = await purchaseEnterpriseService.convertRequisitionToPo(Number(params.id), supplierId)
    session.flash('success', `Talep ${po.ref} satın alma siparişine dönüştürüldü.`)
    return response.redirect(`/purchase/${po.id}`)
  }

  async destroyRequisition({ params, response, session }: HttpContext) {
    const pr = await PurchaseRequisition.find(params.id)
    if (pr) {
      await pr.delete()
      session.flash('success', `${pr.ref} talebi silindi.`)
    }
    return response.redirect('/purchase/requisitions')
  }

  /**
   * Multi-Vendor RFQ & Bid Comparison Matrix (/purchase/rfqs)
   */
  async rfqs({ view, request }: HttpContext) {
    const statusFilter = request.input('status', 'all')
    let query = PurchaseRfq.query()
      .preload('awardedVendor')
      .preload('bids', (q) => q.preload('supplier'))
      .orderBy('created_at', 'desc')
    if (statusFilter !== 'all') query = query.where('status', statusFilter)

    const [rfqs, allRfqs, suppliers] = await Promise.all([
      query,
      PurchaseRfq.query(),
      Contact.query().where('is_supplier', true).orderBy('name', 'asc'),
    ])

    const enriched = rfqs.map((r) => {
      const scoredBids = ProcurementEngine.scoreRfqBids(
        r.bids.map((b) => ({
          id: b.id,
          supplierId: b.supplierId,
          supplierName: b.supplier?.name || `Tedarikçi #${b.supplierId}`,
          totalPrice: Number(b.totalPrice || 0),
          leadTimeDays: Number(b.leadTimeDays || 7),
          qualityScore: Number(b.qualityScore || 80),
          paymentTerms: b.paymentTerms,
          isWinner: Boolean(b.isWinner),
        }))
      )
      return {
        ...r.serialize(),
        awardedVendorName: r.awardedVendor?.name || null,
        scoredBids,
      }
    })

    const counts = {
      all: allRfqs.length,
      open: allRfqs.filter((r) => r.status === 'open').length,
      comparing: allRfqs.filter((r) => r.status === 'comparing').length,
      awarded: allRfqs.filter((r) => r.status === 'awarded').length,
    }

    return view.render('purchase::rfqs', {
      rfqs: enriched,
      counts,
      statusFilter,
      suppliers,
    })
  }

  async storeRfq({ request, response, session }: HttpContext) {
    const title = String(request.input('title') || '').trim()
    if (!title) {
      session.flash('error', 'Teklif talebi (RFQ) başlığı zorunludur.')
      return response.redirect('/purchase/rfqs')
    }
    const rfq = await purchaseEnterpriseService.createRfq({
      title,
      deadlineDate: request.input('deadline_date'),
      notes: request.input('notes'),
    })
    session.flash('success', `${rfq.ref} çoklu tedarikçi teklif talebi açıldı.`)
    return response.redirect('/purchase/rfqs')
  }

  async storeRfqBid({ params, request, response, session }: HttpContext) {
    const supplierId = Number(request.input('supplier_id'))
    const totalPrice = Number(request.input('total_price') || 0)
    if (!supplierId || totalPrice <= 0) {
      session.flash('error', 'Geçerli bir tedarikçi ve teklif tutarı girin.')
      return response.redirect('/purchase/rfqs')
    }
    await purchaseEnterpriseService.addRfqBid(Number(params.id), {
      supplierId,
      totalPrice,
      leadTimeDays: Number(request.input('lead_time_days') || 7),
      paymentTerms: request.input('payment_terms'),
      qualityScore: Number(request.input('quality_score') || 80),
      notes: request.input('notes'),
    })
    session.flash('success', 'Tedarikçi teklifi karşılaştırma matrisine eklendi.')
    return response.redirect('/purchase/rfqs')
  }

  async awardRfqBid({ params, response, session }: HttpContext) {
    const po = await purchaseEnterpriseService.awardRfqBid(Number(params.id), Number(params.bidId))
    session.flash(
      'success',
      `Kazanan teklif onaylandı ve ${po.ref} satın alma siparişi oluşturuldu.`
    )
    return response.redirect(`/purchase/${po.id}`)
  }

  async destroyRfq({ params, response, session }: HttpContext) {
    const rfq = await PurchaseRfq.find(params.id)
    if (rfq) {
      await rfq.delete()
      session.flash('success', `${rfq.ref} silindi.`)
    }
    return response.redirect('/purchase/rfqs')
  }

  /**
   * Blanket Purchase Agreements (/purchase/agreements)
   */
  async agreements({ view, request }: HttpContext) {
    const statusFilter = request.input('status', 'all')
    let query = PurchaseAgreement.query().preload('supplier').orderBy('end_date', 'asc')
    if (statusFilter !== 'all') query = query.where('status', statusFilter)

    const [agreements, allAgreements, suppliers] = await Promise.all([
      query,
      PurchaseAgreement.query(),
      Contact.query().where('is_supplier', true).orderBy('name', 'asc'),
    ])

    const counts = {
      all: allAgreements.length,
      active: allAgreements.filter((a) => a.status === 'active').length,
      expired: allAgreements.filter((a) => a.status === 'expired').length,
    }

    return view.render('purchase::agreements', {
      agreements,
      counts,
      statusFilter,
      suppliers,
    })
  }

  async storeAgreement({ request, response, session }: HttpContext) {
    const title = String(request.input('title') || '').trim()
    const supplierId = Number(request.input('supplier_id'))
    if (!title || !supplierId) {
      session.flash('error', 'Sözleşme başlığı ve tedarikçi zorunludur.')
      return response.redirect('/purchase/agreements')
    }
    const today = new Date().toISOString().slice(0, 10)
    const nextYear = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10)
    const agr = await purchaseEnterpriseService.createAgreement({
      title,
      supplierId,
      agreementType: request.input('agreement_type') || 'blanket',
      startDate: request.input('start_date') || today,
      endDate: request.input('end_date') || nextYear,
      targetAmount: Number(request.input('target_amount') || 0),
      paymentTerms: request.input('payment_terms'),
      notes: request.input('notes'),
    })
    session.flash('success', `${agr.ref} çerçeve sözleşmesi kaydedildi.`)
    return response.redirect('/purchase/agreements')
  }

  async destroyAgreement({ params, response, session }: HttpContext) {
    const agr = await PurchaseAgreement.find(params.id)
    if (agr) {
      await agr.delete()
      session.flash('success', `${agr.ref} sözleşmesi silindi.`)
    }
    return response.redirect('/purchase/agreements')
  }

  /**
   * 3-Way Matching Control Center (/purchase/matching)
   */
  async matching({ view }: HttpContext) {
    const settings = await purchaseEnterpriseService.getSettings()
    const orders = await PurchaseOrder.query()
      .where('status', 'confirmed')
      .preload('supplier')
      .preload('lines')
      .orderBy('order_date', 'desc')

    const rows = orders.map((po) => {
      const match = ProcurementEngine.evaluateThreeWayMatch(
        po.lines.map((l) => ({
          productName: l.productName,
          qtyOrdered: Number(l.qty || 0),
          qtyReceived: Number(l.qtyReceived || 0),
          qtyBilled: Number(l.qtyBilled || 0),
          unitPrice: Number(l.unitPrice || 0),
        })),
        settings.matchingTolerancePercent
      )
      return {
        id: po.id,
        ref: po.ref,
        supplierName: po.supplier?.name || '—',
        orderDate: po.orderDate,
        totalAmount: Number(po.totalAmount || 0),
        match,
      }
    })

    const kpis = {
      total: rows.length,
      matched: rows.filter((r) => r.match.status === 'matched').length,
      pending: rows.filter((r) => r.match.status === 'pending').length,
      variance: rows.filter((r) => r.match.status === 'variance').length,
    }

    return view.render('purchase::matching', {
      rows,
      kpis,
      tolerance: settings.matchingTolerancePercent,
    })
  }
}
