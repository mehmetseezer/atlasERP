import type { HttpContext } from '@adonisjs/core/http'
import QualityCheck from '../models/quality_check.ts'
import QualityAlert from '../models/quality_alert.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import ManufacturingOrder from '../../mrp/models/manufacturing_order.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'

export default class QualityController {
  /**
   * 🔬 Kalite Kontrol Muayene ve Test Listesi
   */
  async index({ request, view }: HttpContext) {
    const status = request.input('status')
    const testType = request.input('test_type')
    const q = request.input('q')

    let query = QualityCheck.query().preload('product').preload('manufacturingOrder').orderBy('id', 'desc')

    if (status && status !== 'all') {
      query = query.where('status', status)
    }

    if (testType && testType !== 'all') {
      query = query.where('test_type', testType)
    }

    if (q) {
      query = query.where((b) => {
        b.whereILike('code', `%${q}%`)
          .orWhereILike('title', `%${q}%`)
          .orWhereILike('inspector_name', `%${q}%`)
      })
    }

    const checks = await query
    const products = await ProductTemplate.query().where('status', 'active').orderBy('name', 'asc')
    const orders = await ManufacturingOrder.query().whereIn('status', ['confirmed', 'in_progress', 'done']).orderBy('id', 'desc')

    // İstatistikler
    const all = await QualityCheck.all()
    const stats = {
      total: all.length,
      passed: all.filter((c) => c.status === 'pass').length,
      failed: all.filter((c) => c.status === 'fail').length,
      pending: all.filter((c) => c.status === 'none').length,
    }

    return view.render('quality::index', {
      checks,
      products,
      orders,
      stats,
      filters: { status, testType, q },
    })
  }

  /**
   * ➕ Yeni Kalite Kontrol Noktası Ekle
   */
  async store({ request, response, session }: HttpContext) {
    const productId = Number(request.input('product_id'))
    const moId = request.input('mo_id') ? Number(request.input('mo_id')) : null
    const title = request.input('title', 'Giriş / Proses Kalite Muayenesi').trim()
    const testType = request.input('test_type', 'pass_fail') as 'pass_fail' | 'measure'
    const normValue = request.input('norm_value') ? request.input('norm_value').trim() : null
    const inspectorName = request.input('inspector_name', 'Kalite Kontrol Uzmanı').trim()
    const notes = request.input('notes') ? request.input('notes').trim() : null

    if (!productId) {
      session.flash('error', 'Lütfen denetlenecek ürünü seçiniz.')
      return response.redirect('/quality')
    }

    const ref = await generateSequence(QualityCheck, {
      field: 'code',
      prefix: 'QC',
      digits: 4,
    })

    const qc = await QualityCheck.create({
      code: ref,
      productId,
      moId,
      title,
      testType,
      normValue,
      status: 'none',
      inspectorName,
      notes,
    })

    await audit.log({
      module: 'quality',
      action: 'Oluşturuldu',
      summary: `Yeni Kalite Kontrol Noktası (${qc.code}) tanımlandı.`,
      entityType: 'quality_check',
      entityId: qc.id,
    })

    session.flash('success', `Kalite kontrol kaydı (${qc.code}) başarıyla oluşturuldu.`)
    return response.redirect('/quality')
  }

  /**
   * ✅ Kalite Onayı Ver (PASS)
   */
  async pass({ params, request, response, session }: HttpContext) {
    const qc = await QualityCheck.query().where('id', params.id).preload('product').first()
    if (!qc) {
      session.flash('error', 'Kalite kontrol kaydı bulunamadı.')
      return response.redirect('/quality')
    }

    const actualValue = request.input('actual_value') ? request.input('actual_value').trim() : null

    qc.status = 'pass'
    if (actualValue) qc.actualValue = actualValue
    await qc.save()

    await audit.log({
      module: 'quality',
      action: 'Kalite Onaylandı',
      summary: `[${qc.code}] "${qc.product ? qc.product.name : 'Ürün'}" kalite testinden geçti (PASS).`,
      entityType: 'quality_check',
      entityId: qc.id,
    })

    session.flash('success', `${qc.code} kalite kontrolü ONAYLANDI (PASS).`)
    return response.redirect('/quality')
  }

  /**
   * ❌ Kalite Reddi Ver (FAIL)
   */
  async fail({ params, request, response, session }: HttpContext) {
    const qc = await QualityCheck.query().where('id', params.id).preload('product').first()
    if (!qc) {
      session.flash('error', 'Kalite kontrol kaydı bulunamadı.')
      return response.redirect('/quality')
    }

    const actualValue = request.input('actual_value') ? request.input('actual_value').trim() : null
    const notes = request.input('notes') ? request.input('notes').trim() : qc.notes

    qc.status = 'fail'
    if (actualValue) qc.actualValue = actualValue
    if (notes) qc.notes = notes
    await qc.save()

    await audit.log({
      module: 'quality',
      action: 'Kalite Reddi',
      summary: `[${qc.code}] "${qc.product ? qc.product.name : 'Ürün'}" kalite testinden KALDI (FAIL).`,
      entityType: 'quality_check',
      entityId: qc.id,
    })

    session.flash('error', `${qc.code} kalite kontrolü REDDEDİLDİ (FAIL).`)
    return response.redirect('/quality')
  }

  /**
   * ⚠️ Kalite Uyarıları & DÖF Listesi (Quality Alerts)
   */
  async alerts({ view }: HttpContext) {
    const alerts = await QualityAlert.query().preload('product').orderBy('id', 'desc')
    const products = await ProductTemplate.query().where('status', 'active').orderBy('name', 'asc')

    return view.render('quality::alerts', {
      alerts,
      products,
      totalCount: alerts.length,
    })
  }

  /**
   * ➕ Yeni Kalite Uyarısı / DÖF Oluştur
   */
  async storeAlert({ request, response, session }: HttpContext) {
    const title = request.input('title', 'Kalite Sapması / Hata Bildirimi').trim()
    const productId = request.input('product_id') ? Number(request.input('product_id')) : null
    const priority = Number(request.input('priority', '2'))
    const rootCause = request.input('root_cause') ? request.input('root_cause').trim() : null
    const actionPlan = request.input('action_plan') ? request.input('action_plan').trim() : null
    const author = request.input('author', 'Kalite Sorumlusu').trim()

    const ref = await generateSequence(QualityAlert, {
      field: 'code',
      prefix: 'QA',
      digits: 4,
    })

    const alert = await QualityAlert.create({
      code: ref,
      title,
      productId,
      priority,
      stage: 'new',
      rootCause,
      actionPlan,
      author,
    })

    await audit.log({
      module: 'quality',
      action: 'Kalite Uyarısı Açıldı',
      summary: `Yeni Kalite Uyarısı (${alert.code}) oluşturuldu: ${title}`,
      entityType: 'quality_alert',
      entityId: alert.id,
    })

    session.flash('success', `Kalite uyarısı (${alert.code}) başarıyla kaydedildi.`)
    return response.redirect('/quality/alerts')
  }
}
