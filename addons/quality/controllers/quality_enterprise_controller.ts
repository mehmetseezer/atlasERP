import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import qualityEnterpriseService from '../services/quality_enterprise_service.ts'
import type { QuarantineSourceType, QuarantineStatus } from '../models/quality_quarantine.ts'

export default class QualityEnterpriseController {
  /**
   * Quarantine & Usage Decision (UD) Workspace
   */
  async quarantine({ view, request }: HttpContext) {
    const status = request.input('status', 'all')
    const data = await qualityEnterpriseService.getQuarantineWorkspace(status)
    return view.render('quality::quarantine', data)
  }

  /**
   * Creates a new Quarantine record
   */
  async storeQuarantine({ request, response, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const productId = Number(request.input('product_id'))
    const quantity = Number(request.input('quantity', 1))
    const reason = String(request.input('reason', '')).trim()
    const sourceType = String(request.input('source_type', 'incoming')) as QuarantineSourceType
    const lotNumber = String(request.input('lot_number', '')).trim() || null
    const notes = String(request.input('notes', '')).trim() || null

    if (!productId || !reason) {
      session.flash('error', 'Ürün ve karantina gerekçesi zorunludur.')
      return response.redirect('/quality/quarantine')
    }

    const item = await qualityEnterpriseService.createQuarantine(companyId, {
      productId,
      quantity,
      sourceType,
      lotNumber,
      reason,
      notes,
    })

    await audit.log({
      module: 'quality',
      action: 'Karantina Kaydı Oluşturuldu',
      summary: `${item.code} — ${quantity} adet ürün karantinaya alındı.`,
      entityType: 'quality_quarantine',
      entityId: item.id,
    })

    session.flash('success', `${item.code} numaralı karantina kaydı oluşturuldu.`)
    return response.redirect('/quality/quarantine')
  }

  /**
   * Applies a SAP-style Usage Decision (release / rework / returned_vendor / scrapped)
   */
  async usageDecision({ params, request, response, session, auth }: HttpContext) {
    const id = Number(params.id)
    const decision = String(request.input('decision', '')) as QuarantineStatus
    const validDecisions: QuarantineStatus[] = ['released', 'rework', 'returned_vendor', 'scrapped']

    if (!validDecisions.includes(decision)) {
      session.flash('error', 'Geçersiz kullanım kararı.')
      return response.redirect('/quality/quarantine')
    }

    const user = (auth as { user?: { fullName?: string; email?: string } })?.user
    const decidedBy = user?.fullName || user?.email || 'Kalite Mühendisi'

    const item = await qualityEnterpriseService.applyUsageDecision(id, decision, decidedBy)

    await audit.log({
      module: 'quality',
      action: 'Kullanım Kararı Verildi',
      summary: `${item.code} için karar: ${item.statusMeta.label}`,
      entityType: 'quality_quarantine',
      entityId: item.id,
    })

    session.flash('success', `${item.code}: ${item.statusMeta.label} kararı uygulandı.`)
    return response.redirect('/quality/quarantine')
  }

  /**
   * Measuring & Test Equipment Calibration Registry
   */
  async calibrations({ view, request, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const status = request.input('status', 'all')
    const data = await qualityEnterpriseService.getCalibrationWorkspace(companyId, status)
    return view.render('quality::calibrations', data)
  }

  /**
   * Registers a new test device for calibration tracking
   */
  async storeCalibration({ request, response, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const equipmentCode = String(request.input('equipment_code', '')).trim()
    const equipmentName = String(request.input('equipment_name', '')).trim()
    const lastCalibratedOn = String(request.input('last_calibrated_on', '')).trim()
    const calibrationIntervalDays = Number(request.input('calibration_interval_days', 365))

    if (!equipmentCode || !equipmentName) {
      session.flash('error', 'Cihaz kodu ve cihaz adı zorunludur.')
      return response.redirect('/quality/calibrations')
    }

    const device = await qualityEnterpriseService.createCalibration(companyId, {
      equipmentCode,
      equipmentName,
      serialNumber: String(request.input('serial_number', '')).trim() || null,
      location: String(request.input('location', '')).trim() || null,
      calibrationIntervalDays,
      lastCalibratedOn,
      certificateNo: String(request.input('certificate_no', '')).trim() || null,
      calibratedBy: String(request.input('calibrated_by', '')).trim() || null,
      notes: String(request.input('notes', '')).trim() || null,
    })

    await audit.log({
      module: 'quality',
      action: 'Kalibrasyon Cihazı Eklendi',
      summary: `${device.equipmentCode} — ${device.equipmentName} kalibrasyon takibine alındı.`,
      entityType: 'quality_calibration',
      entityId: device.id,
    })

    session.flash('success', `${device.equipmentCode} cihazı kalibrasyon listesine eklendi.`)
    return response.redirect('/quality/calibrations')
  }

  /**
   * Renews a device calibration certificate
   */
  async renewCalibration({ params, request, response, session, auth }: HttpContext) {
    const id = Number(params.id)
    const user = (auth as { user?: { fullName?: string; email?: string } })?.user
    const calibratedBy =
      String(request.input('calibrated_by', '')).trim() ||
      user?.fullName ||
      user?.email ||
      'Kalibrasyon Lab'
    const certificateNo = String(request.input('certificate_no', '')).trim() || null

    const device = await qualityEnterpriseService.renewCalibration(id, certificateNo, calibratedBy)

    await audit.log({
      module: 'quality',
      action: 'Kalibrasyon Yenilendi',
      summary: `${device.equipmentCode} kalibrasyonu yenilendi (Sonraki: ${device.nextDueOn}).`,
      entityType: 'quality_calibration',
      entityId: device.id,
    })

    session.flash('success', `${device.equipmentCode} kalibrasyonu yenilendi.`)
    return response.redirect('/quality/calibrations')
  }

  /**
   * Quality & SPC Analytics Workspace
   */
  async analytics({ view, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const data = await qualityEnterpriseService.getAnalyticsWorkspace(companyId)
    return view.render('quality::analytics', data)
  }

  /**
   * Persistent Quality Settings
   */
  async settings({ view, request, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const config = await qualityEnterpriseService.getOrCreateSettings(companyId)
    const currentTab = request.input('tab', 'general')
    return view.render('quality::settings', { config, currentTab })
  }

  /**
   * Updates persistent Quality Settings
   */
  async updateSettings({ request, response, session }: HttpContext) {
    const companyId = Number(session.get('active_company_id') || 1)
    const tab = request.input('tab', 'general')

    const setting = await qualityEnterpriseService.updateSettings(companyId, {
      checkPrefix: request.input('check_prefix'),
      alertPrefix: request.input('alert_prefix'),
      quarantinePrefix: request.input('quarantine_prefix'),
      defaultAqlLevel: request.input('default_aql_level'),
      autoQuarantineOnFail: Boolean(request.input('auto_quarantine_on_fail')),
      autoNcrOnFail: Boolean(request.input('auto_ncr_on_fail')),
      blockMrpOnOpenNcr: Boolean(request.input('block_mrp_on_open_ncr')),
      targetFpyPct: Number(request.input('target_fpy_pct')),
      calibrationAlertDays: Number(request.input('calibration_alert_days')),
    })

    await audit.log({
      module: 'quality',
      action: 'Kalite Ayarları Güncellendi',
      summary: `AQL: ${setting.defaultAqlLevel}, Hedef FPY: %${setting.targetFpyPct}`,
      entityType: 'quality_settings',
      entityId: setting.id,
    })

    session.flash('success', 'Kalite yönetimi parametreleri veritabanına kaydedildi.')
    return response.redirect(`/quality/settings?tab=${tab}`)
  }
}
