import type { HttpContext } from '@adonisjs/core/http'
import QualityCheck from '../models/quality_check.ts'
import QualityAlert from '../models/quality_alert.ts'
import QualityPoint from '../models/quality_point.ts'
import QualityTeam from '../models/quality_team.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import ManufacturingOrder from '../../mrp/models/manufacturing_order.ts'
import Contact from '../../contacts/models/contact.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'

export default class QualityController {
  /**
   * 📊 Kalite Kontrol Gösterge Paneli & Analitiği (Dashboard)
   */
  async overview({ view }: HttpContext) {
    const allChecks = await QualityCheck.all()
    const allAlerts = await QualityAlert.all()
    const pointsCount = await QualityPoint.query().where('active', true).count('* as total')
    const teams = await QualityTeam.all()

    const passedCount = allChecks.filter((c) => c.status === 'pass').length
    const failedCount = allChecks.filter((c) => c.status === 'fail').length
    const pendingCount = allChecks.filter((c) => c.status === 'none').length
    const totalTested = passedCount + failedCount

    const passRate = totalTested > 0 ? Math.round((passedCount / totalTested) * 100) : 100
    const defectRate = totalTested > 0 ? Math.round((failedCount / totalTested) * 100) : 0

    // Son Muayeneler & Uyarılar
    const recentChecks = await QualityCheck.query().preload('product').orderBy('id', 'desc').limit(5)
    const recentAlerts = await QualityAlert.query().preload('product').orderBy('id', 'desc').limit(5)

    // Kök Neden Dağılımı
    const rootCauses = {
      supplier: allAlerts.filter((a) => a.rootCauseType === 'supplier').length,
      machine: allAlerts.filter((a) => a.rootCauseType === 'machine').length,
      operator: allAlerts.filter((a) => a.rootCauseType === 'operator').length,
      design: allAlerts.filter((a) => a.rootCauseType === 'design').length,
      material: allAlerts.filter((a) => a.rootCauseType === 'material').length,
      process: allAlerts.filter((a) => a.rootCauseType === 'process').length,
    }

    return view.render('quality::overview', {
      kpi: {
        totalChecks: allChecks.length,
        passedCount,
        failedCount,
        pendingCount,
        passRate,
        defectRate,
        openAlerts: allAlerts.filter((a) => a.stage !== 'solved').length,
        totalPoints: (pointsCount[0] as any)?.total || 0,
        teamsCount: teams.length,
      },
      recentChecks,
      recentAlerts,
      rootCauses,
      teams,
    })
  }

  /**
   * 🎯 Kalite Kontrol Noktaları / Tetikleme Kuralları (Quality Points)
   */
  async points({ request, view }: HttpContext) {
    const operationType = request.input('operation_type')
    const q = request.input('q')

    let query = QualityPoint.query().preload('product').orderBy('id', 'desc')

    if (operationType && operationType !== 'all') {
      query = query.where('operation_type', operationType)
    }

    if (q) {
      query = query.where((b) => {
        b.whereILike('code', `%${q}%`)
          .orWhereILike('title', `%${q}%`)
          .orWhereILike('team', `%${q}%`)
      })
    }

    const pointsList = await query
    const products = await ProductTemplate.query().where('status', 'active').orderBy('name', 'asc')
    let teams = await QualityTeam.all()

    if (teams.length === 0) {
      await QualityTeam.createMany([
        { code: 'IQC', name: 'Giriş Kalite Kontrol (IQC)', leadName: 'Giriş Muayene Uzmanı', color: '#06b6d4' },
        { code: 'IPQC', name: 'Proses & Hat İçi Kalite (IPQC)', leadName: 'Hat Kalite Mühendisi', color: '#10b981' },
        { code: 'OQC', name: 'Son Kontrol & Sevkiyat (OQC)', leadName: 'Sevkiyat Kontrolörü', color: '#f59e0b' },
      ])
      teams = await QualityTeam.all()
    }

    return view.render('quality::points', {

      points: pointsList,
      products,
      teams,
      filters: { operationType, q },
    })
  }

  /**
   * ➕ Yeni Kalite Kontrol Noktası Tanımla
   */
  async storePoint({ request, response, session }: HttpContext) {
    const title = request.input('title', 'Giriş Kalite Muayenesi').trim()
    const productId = request.input('product_id') ? Number(request.input('product_id')) : null
    const operationType = request.input('operation_type', 'receipt') as 'receipt' | 'delivery' | 'manufacturing'
    const testType = request.input('test_type', 'pass_fail') as 'pass_fail' | 'measure' | 'instructions'
    const normValue = request.input('norm_value') ? request.input('norm_value').trim() : null
    const toleranceMin = request.input('tolerance_min') ? Number(request.input('tolerance_min')) : null
    const toleranceMax = request.input('tolerance_max') ? Number(request.input('tolerance_max')) : null
    const normUnit = request.input('norm_unit', 'mm').trim()
    const frequency = request.input('frequency', 'all') as 'all' | 'random' | 'periodic'
    const randomPercentage = Number(request.input('random_percentage', '100'))
    const team = request.input('team', 'IQC').trim()
    const instructions = request.input('instructions') ? request.input('instructions').trim() : null

    const ref = await generateSequence(QualityPoint, {
      column: 'code',
      prefix: 'QCP',
      padding: 4,
    })

    const point = await QualityPoint.create({
      code: ref,
      title,
      productId,
      operationType,
      testType,
      normValue,
      toleranceMin,
      toleranceMax,
      normUnit,
      frequency,
      randomPercentage,
      team,
      instructions,
      active: true,
    })

    await audit.log({
      module: 'quality',
      action: 'Kontrol Noktası Eklendi',
      summary: `Yeni Kalite Kontrol Noktası (${point.code} - ${point.title}) tanımlandı.`,
      entityType: 'quality_point',
      entityId: point.id,
    })

    session.flash('success', `Kontrol noktası (${point.code}) başarıyla oluşturuldu.`)
    return response.redirect('/quality/points')
  }

  /**
   * 🗑️ Kalite Kontrol Noktasını Sil / Pasife Al
   */
  async deletePoint({ params, response, session }: HttpContext) {
    const point = await QualityPoint.find(params.id)
    if (point) {
      await point.delete()
      session.flash('success', 'Kalite kontrol noktası silindi.')
    }
    return response.redirect('/quality/points')
  }

  /**
   * 🔬 Kalite Kontrol Muayeneleri & Test Listesi (Quality Checks)
   */
  async checks({ request, view }: HttpContext) {
    const status = request.input('status')
    const testType = request.input('test_type')
    const q = request.input('q')

    let query = QualityCheck.query().preload('product').preload('manufacturingOrder').preload('point').orderBy('id', 'desc')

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

    const checksList = await query
    const products = await ProductTemplate.query().where('status', 'active').orderBy('name', 'asc')
    const orders = await ManufacturingOrder.query().whereIn('status', ['confirmed', 'in_progress', 'done']).orderBy('id', 'desc')
    const pointsList = await QualityPoint.query().where('active', true).orderBy('title', 'asc')

    // İstatistikler
    const all = await QualityCheck.all()
    const stats = {
      total: all.length,
      passed: all.filter((c) => c.status === 'pass').length,
      failed: all.filter((c) => c.status === 'fail').length,
      pending: all.filter((c) => c.status === 'none').length,
    }

    return view.render('quality::index', {
      checks: checksList,
      products,
      orders,
      points: pointsList,
      stats,
      filters: { status, testType, q },
    })
  }

  /**
   * ➕ Yeni Kalite Muayenesi Başlat
   */
  async storeCheck({ request, response, session }: HttpContext) {
    const productId = Number(request.input('product_id'))
    const pointId = request.input('point_id') ? Number(request.input('point_id')) : null
    const moId = request.input('mo_id') ? Number(request.input('mo_id')) : null
    const title = request.input('title', 'Giriş / Proses Kalite Muayenesi').trim()
    const operationType = request.input('operation_type', 'receipt') as 'receipt' | 'delivery' | 'manufacturing'
    const testType = request.input('test_type', 'pass_fail') as 'pass_fail' | 'measure' | 'instructions'
    const normValue = request.input('norm_value') ? request.input('norm_value').trim() : null
    const toleranceMin = request.input('tolerance_min') ? Number(request.input('tolerance_min')) : null
    const toleranceMax = request.input('tolerance_max') ? Number(request.input('tolerance_max')) : null
    const normUnit = request.input('norm_unit', 'mm').trim()
    const team = request.input('team', 'IQC').trim()
    const inspectorName = request.input('inspector_name', 'Kalite Kontrol Uzmanı').trim()
    const notes = request.input('notes') ? request.input('notes').trim() : null

    if (!productId) {
      session.flash('error', 'Lütfen denetlenecek ürünü seçiniz.')
      return response.redirect('/quality/checks')
    }

    const ref = await generateSequence(QualityCheck, {
      column: 'code',
      prefix: 'QC',
      padding: 4,
    })

    const qc = await QualityCheck.create({
      code: ref,
      pointId,
      productId,
      moId,
      title,
      operationType,
      testType,
      normValue,
      toleranceMin,
      toleranceMax,
      normUnit,
      status: 'none',
      team,
      inspectorName,
      notes,
    })

    await audit.log({
      module: 'quality',
      action: 'Muayene Başlatıldı',
      summary: `Yeni Kalite Kontrol Testi (${qc.code}) oluşturuldu.`,
      entityType: 'quality_check',
      entityId: qc.id,
    })

    session.flash('success', `Kalite kontrol kaydı (${qc.code}) başarıyla oluşturuldu.`)
    return response.redirect('/quality/checks')
  }

  /**
   * ✅ Kalite Onayı Ver (PASS)
   */
  async pass({ params, request, response, session }: HttpContext) {
    const qc = await QualityCheck.query().where('id', params.id).preload('product').first()
    if (!qc) {
      session.flash('error', 'Kalite kontrol kaydı bulunamadı.')
      return response.redirect('/quality/checks')
    }

    const actualValue = request.input('actual_value') ? request.input('actual_value').trim() : null
    const actualMeasure = request.input('actual_measure') ? Number(request.input('actual_measure')) : null

    qc.status = 'pass'
    if (actualValue) qc.actualValue = actualValue
    if (actualMeasure !== null) qc.actualMeasure = actualMeasure
    await qc.save()

    await audit.log({
      module: 'quality',
      action: 'Kalite Onaylandı',
      summary: `[${qc.code}] "${qc.product ? qc.product.name : 'Ürün'}" kalite testinden geçti (PASS).`,
      entityType: 'quality_check',
      entityId: qc.id,
    })

    session.flash('success', `${qc.code} kalite kontrolü ONAYLANDI (PASS).`)
    return response.redirect('/quality/checks')
  }

  /**
   * ❌ Kalite Reddi Ver (FAIL) & Otomatik DÖF Açma Seçeneği
   */
  async fail({ params, request, response, session }: HttpContext) {
    const qc = await QualityCheck.query().where('id', params.id).preload('product').first()
    if (!qc) {
      session.flash('error', 'Kalite kontrol kaydı bulunamadı.')
      return response.redirect('/quality/checks')
    }

    const actualValue = request.input('actual_value') ? request.input('actual_value').trim() : null
    const actualMeasure = request.input('actual_measure') ? Number(request.input('actual_measure')) : null
    const failureReason = request.input('failure_reason', 'Tolerans dışı ölçüm / Görsel kusur').trim()
    const notes = request.input('notes') ? request.input('notes').trim() : qc.notes
    const createAlert = request.input('create_alert') === 'on' || request.input('create_alert') === '1'

    qc.status = 'fail'
    if (actualValue) qc.actualValue = actualValue
    if (actualMeasure !== null) qc.actualMeasure = actualMeasure
    qc.failureReason = failureReason
    if (notes) qc.notes = notes
    await qc.save()

    // Otomatik Kalite Uyarısı (DÖF) Aç
    if (createAlert) {
      const alertRef = await generateSequence(QualityAlert, {
        column: 'code',
        prefix: 'QA',
        padding: 4,
      })

      await QualityAlert.create({
        code: alertRef,
        title: `Uygunsuzluk: ${qc.code} - ${qc.product ? qc.product.name : 'Ürün'}`,
        checkId: qc.id,
        productId: qc.productId,
        priority: 3,
        stage: 'new',
        rootCauseType: 'process',
        rootCause: failureReason,
        actionPlan: 'Kusurlu parti karantinaya alındı, kök neden incelemesi başlatıldı.',
        author: qc.inspectorName || 'Kalite Sorumlusu',
      })
    }

    await audit.log({
      module: 'quality',
      action: 'Kalite Reddi',
      summary: `[${qc.code}] "${qc.product ? qc.product.name : 'Ürün'}" kalite testinden KALDI (FAIL). Gerekçe: ${failureReason}`,
      entityType: 'quality_check',
      entityId: qc.id,
    })

    session.flash('error', `${qc.code} kalite kontrolü REDDEDİLDİ (FAIL).`)
    return response.redirect('/quality/checks')
  }

  /**
   * ⚠️ Kalite Uyarıları & DÖF (Kanban Board)
   */
  async alerts({ view }: HttpContext) {
    const alerts = await QualityAlert.query().preload('product').preload('partner').preload('check').orderBy('id', 'desc')
    const products = await ProductTemplate.query().where('status', 'active').orderBy('name', 'asc')
    const contacts = await Contact.query().orderBy('name', 'asc').limit(50)

    const kanban = {
      new: alerts.filter((a) => a.stage === 'new'),
      in_progress: alerts.filter((a) => a.stage === 'in_progress'),
      root_cause: alerts.filter((a) => a.stage === 'root_cause'),
      action_taken: alerts.filter((a) => a.stage === 'action_taken'),
      solved: alerts.filter((a) => a.stage === 'solved'),
    }

    return view.render('quality::alerts', {
      alerts,
      kanban,
      products,
      contacts,
      totalCount: alerts.length,
    })
  }

  /**
   * ➕ Yeni Kalite Uyarısı / DÖF Oluştur
   */
  async storeAlert({ request, response, session }: HttpContext) {
    const title = request.input('title', 'Kalite Sapması / Hata Bildirimi').trim()
    const productId = request.input('product_id') ? Number(request.input('product_id')) : null
    const partnerId = request.input('partner_id') ? Number(request.input('partner_id')) : null
    const priority = Number(request.input('priority', '2'))
    const rootCauseType = request.input('root_cause_type', 'process') as any
    const rootCause = request.input('root_cause') ? request.input('root_cause').trim() : null
    const actionPlan = request.input('action_plan') ? request.input('action_plan').trim() : null
    const author = request.input('author', 'Kalite Sorumlusu').trim()
    const assignedTo = request.input('assigned_to') ? request.input('assigned_to').trim() : null

    const ref = await generateSequence(QualityAlert, {
      column: 'code',
      prefix: 'QA',
      padding: 4,
    })

    const alert = await QualityAlert.create({
      code: ref,
      title,
      productId,
      partnerId,
      priority,
      stage: 'new',
      rootCauseType,
      rootCause,
      actionPlan,
      author,
      assignedTo,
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

  /**
   * 🔄 Kalite Uyarısı Aşama Güncelleme (Kanban Stage)
   */
  async updateAlertStage({ params, request, response, session }: HttpContext) {
    const alert = await QualityAlert.find(params.id)
    if (!alert) {
      session.flash('error', 'Kalite uyarısı bulunamadı.')
      return response.redirect('/quality/alerts')
    }

    const stage = request.input('stage') as any
    if (['new', 'in_progress', 'root_cause', 'action_taken', 'solved'].includes(stage)) {
      alert.stage = stage
      await alert.save()

      await audit.log({
        module: 'quality',
        action: 'DÖF Aşaması Güncellendi',
        summary: `[${alert.code}] aşaması "${stage}" olarak güncellendi.`,
        entityType: 'quality_alert',
        entityId: alert.id,
      })
    }

    session.flash('success', `${alert.code} aşaması güncellendi.`)
    return response.redirect('/quality/alerts')
  }

  /**
   * 👥 Kalite Ekipleri Listesi (Quality Teams)
   */
  async teams({ view }: HttpContext) {
    let teamsList = await QualityTeam.all()

    // Varsayılan ekipleri otomatik oluştur
    if (teamsList.length === 0) {
      await QualityTeam.createMany([
        { code: 'IQC', name: 'Giriş Kalite Kontrol (Incoming QC)', leadName: 'Giriş Muayene Uzmanı', color: '#06b6d4' },
        { code: 'IPQC', name: 'Proses & Hat İçi Kalite (In-Process QC)', leadName: 'Hat Kalite Mühendisi', color: '#10b981' },
        { code: 'OQC', name: 'Son Kontrol & Sevkiyat (Outgoing QC)', leadName: 'Sevkiyat Kontrolörü', color: '#f59e0b' },
      ])
      teamsList = await QualityTeam.all()
    }

    return view.render('quality::teams', {
      teams: teamsList,
    })
  }

  /**
   * ➕ Yeni Kalite Ekibi Ekle
   */
  async storeTeam({ request, response, session }: HttpContext) {
    const code = request.input('code', 'QC').trim().toUpperCase()
    const name = request.input('name', 'Kalite Denetim Ekibi').trim()
    const leadName = request.input('lead_name', 'Ekip Lideri').trim()
    const email = request.input('email') ? request.input('email').trim() : null
    const color = request.input('color', '#06b6d4').trim()

    await QualityTeam.create({
      code,
      name,
      leadName,
      email,
      color,
    })

    session.flash('success', `Kalite ekibi (${name}) oluşturuldu.`)
    return response.redirect('/quality/teams')
  }
}
