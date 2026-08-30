import type { HttpContext } from '@adonisjs/core/http'
import QualityCheck from '../models/quality_check.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import ManufacturingOrder from '../models/manufacturing_order.ts'
import MrpWorkcenter from '../models/mrp_workcenter.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'

export default class QualityController {
  /**
   * 🔬 Kalite Kontrol Test Noktaları Listesi
   */
  async index({ view, request }: HttpContext) {
    const statusFilter = request.input('status', 'all')
    const searchQuery = (request.input('q') || '').trim()

    let query = QualityCheck.query()
      .preload('product')
      .preload('manufacturingOrder')
      .preload('workcenter')
      .orderBy('id', 'desc')

    if (statusFilter && statusFilter !== 'all') {
      query = query.where('status', statusFilter)
    }

    if (searchQuery) {
      query = query.where((q) => {
        q.whereILike('title', `%${searchQuery}%`)
          .orWhereILike('code', `%${searchQuery}%`)
          .orWhereHas('product', (pq) => {
            pq.whereILike('name', `%${searchQuery}%`)
          })
      })
    }

    const [checks, products, orders, workcenters] = await Promise.all([
      query,
      ProductTemplate.query().where('status', 'active').orderBy('name', 'asc'),
      ManufacturingOrder.query().orderBy('id', 'desc'),
      MrpWorkcenter.query().orderBy('name', 'asc'),
    ])

    const totalTests = checks.length
    const passedTests = checks.filter((c) => c.status === 'pass').length
    const failedTests = checks.filter((c) => c.status === 'fail').length
    const pendingTests = checks.filter((c) => c.status === 'none').length
    const passRate = totalTests > 0 ? Math.round((passedTests / totalTests) * 100) : 100

    return view.render('mrp::quality/index', {
      checks,
      products,
      orders,
      workcenters,
      statusFilter,
      searchQuery,
      stats: {
        totalTests,
        passedTests,
        failedTests,
        pendingTests,
        passRate,
      },
    })
  }

  /**
   * ➕ Yeni Kalite Kontrol Noktası Ekle
   */
  async store({ request, response, session }: HttpContext) {
    const productId = Number(request.input('product_id'))
    const moId = request.input('mo_id') ? Number(request.input('mo_id')) : null
    const workcenterId = request.input('workcenter_id') ? Number(request.input('workcenter_id')) : null
    const title = (request.input('title') || '').trim()
    const testType = request.input('test_type') || 'pass_fail'
    const normValue = (request.input('norm_value') || '').trim() || null
    const inspectorName = (request.input('inspector_name') || 'Kalite Kontrol Uzmanı').trim()
    const notes = (request.input('notes') || '').trim() || null

    if (!productId || !title) {
      session.flash('error', 'Lütfen test edilecek ürünü ve test başlığını giriniz.')
      return response.redirect().back()
    }

    const ref = await generateSequence(QualityCheck, {
      prefix: 'QC',
      year: new Date().getFullYear(),
      padding: 4,
      column: 'code',
    })

    const qc = await QualityCheck.create({
      code: ref,
      productId,
      moId,
      workcenterId,
      title,
      testType,
      normValue,
      status: 'none',
      inspectorName,
      notes,
    })

    await audit.log({
      module: 'mrp',
      action: 'Kalite Kontrol Noktası Tanımlandı',
      summary: `[${qc.code}] "${qc.title}" kalite kontrol testi açıldı.`,
      entityType: 'quality_check',
      entityId: qc.id,
    })

    session.flash('success', `[${qc.code}] kalite kontrol testi kaydedildi.`)
    return response.redirect('/mrp/quality')
  }

  /**
   * ✅ Kalite Kontrolden Geçti (Pass)
   */
  async pass({ params, request, response, session }: HttpContext) {
    const qc = await QualityCheck.query().where('id', params.id).preload('product').first()
    if (qc) {
      qc.status = 'pass'
      qc.actualValue = request.input('actual_value') || qc.normValue || 'Uygun'
      await qc.save()

      await audit.log({
        module: 'mrp',
        action: 'Kalite Kontrol Onaylandı (Pass)',
        summary: `[${qc.code}] "${qc.title}" testi BAŞARIYLA GEÇTİ (${qc.product?.name}).`,
        entityType: 'quality_check',
        entityId: qc.id,
      })

      session.flash('success', `[${qc.code}] testi GEÇTİ olarak onaylandı.`)
    }
    return response.redirect('/mrp/quality')
  }

  /**
   * ❌ Kalite Kontrolde Kaldı / Hatalı (Fail)
   */
  async fail({ params, request, response, session }: HttpContext) {
    const qc = await QualityCheck.query().where('id', params.id).preload('product').first()
    if (qc) {
      qc.status = 'fail'
      qc.actualValue = request.input('actual_value') || 'Tolerans Dışı / Hatalı'
      await qc.save()

      await audit.log({
        module: 'mrp',
        action: 'Kalite Kontrol Reddedildi (Fail)',
        summary: `[${qc.code}] "${qc.title}" testi KALDI / UYGUNSUZ (${qc.product?.name}).`,
        entityType: 'quality_check',
        entityId: qc.id,
      })

      session.flash('error', `[${qc.code}] testi KALDI olarak işaretlendi.`)
    }
    return response.redirect('/mrp/quality')
  }
}
