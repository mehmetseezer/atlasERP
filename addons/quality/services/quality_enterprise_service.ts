import { DateTime } from 'luxon'
import ProductTemplate from '../../product/models/product_template.ts'
import QualityCheck from '../models/quality_check.ts'
import QualityAlert from '../models/quality_alert.ts'
import QualitySetting from '../models/quality_setting.ts'
import QualityQuarantine, {
  type QuarantineSourceType,
  type QuarantineStatus,
} from '../models/quality_quarantine.ts'
import QualityCalibration, { type CalibrationStatus } from '../models/quality_calibration.ts'
import {
  QualityAnalyticsEngine,
  type CheckAnalyticsInput,
  type AlertAnalyticsInput,
} from '../domain/quality_analytics_engine.ts'

export class QualityEnterpriseService {
  /**
   * Gets or creates persistent Quality settings per company.
   */
  async getOrCreateSettings(companyId: number): Promise<QualitySetting> {
    const cid = companyId || 1
    let setting = await QualitySetting.query().where('company_id', cid).first()
    if (!setting) {
      setting = await QualitySetting.create({
        companyId: cid,
        checkPrefix: 'QC-',
        alertPrefix: 'QA-',
        quarantinePrefix: 'QRN-',
        defaultAqlLevel: '1.5',
        autoQuarantineOnFail: true,
        autoNcrOnFail: true,
        blockMrpOnOpenNcr: false,
        targetFpyPct: 98.0,
        calibrationAlertDays: 30,
      })
    }
    return setting
  }

  /**
   * Persists Quality settings for a company.
   */
  async updateSettings(
    companyId: number,
    payload: {
      checkPrefix?: string
      alertPrefix?: string
      quarantinePrefix?: string
      defaultAqlLevel?: string
      autoQuarantineOnFail?: boolean
      autoNcrOnFail?: boolean
      blockMrpOnOpenNcr?: boolean
      targetFpyPct?: number
      calibrationAlertDays?: number
    }
  ): Promise<QualitySetting> {
    const setting = await this.getOrCreateSettings(companyId)
    if (payload.checkPrefix !== undefined) setting.checkPrefix = payload.checkPrefix.trim() || 'QC-'
    if (payload.alertPrefix !== undefined) setting.alertPrefix = payload.alertPrefix.trim() || 'QA-'
    if (payload.quarantinePrefix !== undefined) {
      setting.quarantinePrefix = payload.quarantinePrefix.trim() || 'QRN-'
    }
    if (payload.defaultAqlLevel !== undefined) {
      setting.defaultAqlLevel = payload.defaultAqlLevel || '1.5'
    }
    if (payload.autoQuarantineOnFail !== undefined) {
      setting.autoQuarantineOnFail = payload.autoQuarantineOnFail
    }
    if (payload.autoNcrOnFail !== undefined) setting.autoNcrOnFail = payload.autoNcrOnFail
    if (payload.blockMrpOnOpenNcr !== undefined) {
      setting.blockMrpOnOpenNcr = payload.blockMrpOnOpenNcr
    }
    if (payload.targetFpyPct !== undefined) {
      setting.targetFpyPct = Math.max(50, Math.min(100, Number(payload.targetFpyPct) || 98))
    }
    if (payload.calibrationAlertDays !== undefined) {
      setting.calibrationAlertDays = Math.max(
        1,
        Math.min(180, Math.round(Number(payload.calibrationAlertDays) || 30))
      )
    }
    await setting.save()
    return setting
  }

  /**
   * Quarantine & Usage Decision (UD) workspace.
   */
  async getQuarantineWorkspace(statusFilter: string) {
    const allItems = await QualityQuarantine.query()
      .preload('product')
      .preload('check')
      .orderBy('id', 'desc')

    const products = await ProductTemplate.query().orderBy('name', 'asc').limit(200)

    const counts = {
      all: allItems.length,
      quarantined: allItems.filter((i) => i.status === 'quarantined').length,
      released: allItems.filter((i) => i.status === 'released').length,
      rework: allItems.filter((i) => i.status === 'rework').length,
      returned_vendor: allItems.filter((i) => i.status === 'returned_vendor').length,
      scrapped: allItems.filter((i) => i.status === 'scrapped').length,
    }

    const totalBlockedQty = allItems
      .filter((i) => i.status === 'quarantined')
      .reduce((sum, i) => sum + Number(i.quantity || 0), 0)

    const activeStatus = statusFilter && statusFilter !== 'all' ? statusFilter : 'all'
    const items =
      activeStatus === 'all' ? allItems : allItems.filter((i) => i.status === activeStatus)

    return { items, products, counts, totalBlockedQty, activeStatus }
  }

  /**
   * Creates a new quarantine isolation record.
   */
  async createQuarantine(
    companyId: number,
    payload: {
      productId: number
      lotNumber?: string | null
      quantity: number
      sourceType: QuarantineSourceType
      reason: string
      notes?: string | null
    }
  ): Promise<QualityQuarantine> {
    const settings = await this.getOrCreateSettings(companyId)
    const count = await QualityQuarantine.query().count('* as total').first()
    const seq = Number(count?.$extras?.total || 0) + 1
    const year = DateTime.now().year
    const code = `${settings.quarantinePrefix}${year}-${String(seq).padStart(4, '0')}`

    return QualityQuarantine.create({
      code,
      productId: payload.productId,
      checkId: null,
      lotNumber: payload.lotNumber || null,
      quantity: Math.max(0.01, Number(payload.quantity) || 1),
      sourceType: payload.sourceType || 'incoming',
      status: 'quarantined',
      reason: payload.reason.trim(),
      notes: payload.notes || null,
    })
  }

  /**
   * Records a SAP-style Usage Decision (UD) on a quarantined stock item.
   */
  async applyUsageDecision(
    id: number,
    decision: QuarantineStatus,
    decidedBy: string
  ): Promise<QualityQuarantine> {
    const item = await QualityQuarantine.findOrFail(id)
    item.status = decision
    item.usageDecisionBy = decidedBy
    item.usageDecisionAt = DateTime.now()
    await item.save()
    return item
  }

  /**
   * Computes live calibration status against alert threshold days.
   */
  private resolveCalibrationStatus(
    nextDueOn: string,
    alertDays: number,
    currentStatus: CalibrationStatus
  ): CalibrationStatus {
    if (currentStatus === 'out_of_service') return 'out_of_service'
    const due = DateTime.fromISO(nextDueOn)
    if (!due.isValid) return 'valid'
    const diffDays = due.diff(DateTime.now().startOf('day'), 'days').days
    if (diffDays < 0) return 'overdue'
    if (diffDays <= alertDays) return 'due_soon'
    return 'valid'
  }

  /**
   * Calibration & Test Equipment workspace.
   */
  async getCalibrationWorkspace(companyId: number, statusFilter: string) {
    const settings = await this.getOrCreateSettings(companyId)
    const alertDays = Number(settings.calibrationAlertDays || 30)

    const allDevices = await QualityCalibration.query().orderBy('next_due_on', 'asc')

    // Sync live expiration statuses cleanly
    for (const dev of allDevices) {
      const computed = this.resolveCalibrationStatus(dev.nextDueOn, alertDays, dev.status)
      if (computed !== dev.status) {
        dev.status = computed
        await dev.save()
      }
    }

    const counts = {
      all: allDevices.length,
      valid: allDevices.filter((d) => d.status === 'valid').length,
      due_soon: allDevices.filter((d) => d.status === 'due_soon').length,
      overdue: allDevices.filter((d) => d.status === 'overdue').length,
      out_of_service: allDevices.filter((d) => d.status === 'out_of_service').length,
    }

    const activeStatus = statusFilter && statusFilter !== 'all' ? statusFilter : 'all'
    const devices =
      activeStatus === 'all' ? allDevices : allDevices.filter((d) => d.status === activeStatus)

    return { devices, counts, activeStatus, alertDays }
  }

  /**
   * Registers a new measuring/test device in the calibration registry.
   */
  async createCalibration(
    companyId: number,
    payload: {
      equipmentCode: string
      equipmentName: string
      serialNumber?: string | null
      location?: string | null
      calibrationIntervalDays: number
      lastCalibratedOn: string
      certificateNo?: string | null
      calibratedBy?: string | null
      notes?: string | null
    }
  ): Promise<QualityCalibration> {
    const settings = await this.getOrCreateSettings(companyId)
    const interval = Math.max(7, Math.round(Number(payload.calibrationIntervalDays) || 365))
    const lastDate = DateTime.fromISO(payload.lastCalibratedOn).isValid
      ? DateTime.fromISO(payload.lastCalibratedOn)
      : DateTime.now()
    const nextDueOn = lastDate.plus({ days: interval }).toISODate() || '2027-01-01'
    const status = this.resolveCalibrationStatus(
      nextDueOn,
      Number(settings.calibrationAlertDays || 30),
      'valid'
    )

    return QualityCalibration.create({
      equipmentCode: payload.equipmentCode.trim().toUpperCase(),
      equipmentName: payload.equipmentName.trim(),
      serialNumber: payload.serialNumber || null,
      location: payload.location || null,
      calibrationIntervalDays: interval,
      lastCalibratedOn: lastDate.toISODate() || '2026-01-01',
      nextDueOn,
      certificateNo: payload.certificateNo || null,
      calibratedBy: payload.calibratedBy || null,
      status,
      notes: payload.notes || null,
    })
  }

  /**
   * Renews a device calibration as of today and shifts next_due_on forward.
   */
  async renewCalibration(id: number, certificateNo?: string | null, calibratedBy?: string | null) {
    const device = await QualityCalibration.findOrFail(id)
    const today = DateTime.now()
    const interval = Math.max(7, Number(device.calibrationIntervalDays || 365))

    device.lastCalibratedOn = today.toISODate() || '2026-01-01'
    device.nextDueOn = today.plus({ days: interval }).toISODate() || '2027-01-01'
    device.status = 'valid'
    if (certificateNo) device.certificateNo = certificateNo.trim()
    if (calibratedBy) device.calibratedBy = calibratedBy.trim()
    await device.save()
    return device
  }

  /**
   * Enterprise Quality & SPC Analytics workspace.
   */
  async getAnalyticsWorkspace(companyId: number) {
    const settings = await this.getOrCreateSettings(companyId)

    const checks = await QualityCheck.query().preload('product').orderBy('id', 'desc').limit(500)
    const alerts = await QualityAlert.query().preload('partner').orderBy('id', 'desc').limit(500)

    const checkInputs: CheckAnalyticsInput[] = checks.map((c) => ({
      id: c.id,
      productId: c.productId,
      productName: c.product?.name || `Ürün #${c.productId}`,
      operationType: c.operationType,
      status: c.status,
      actualMeasure: c.actualMeasure !== null ? Number(c.actualMeasure) : null,
      toleranceMin: c.toleranceMin !== null ? Number(c.toleranceMin) : null,
      toleranceMax: c.toleranceMax !== null ? Number(c.toleranceMax) : null,
      normUnit: c.normUnit,
    }))

    const alertInputs: AlertAnalyticsInput[] = alerts.map((a) => ({
      id: a.id,
      partnerId: a.partnerId,
      partnerName: a.partner?.name || null,
      stage: a.stage,
      priority: Number(a.priority || 2),
      rootCauseType: a.rootCauseType,
    }))

    const stageMetrics = QualityAnalyticsEngine.computeStageMetrics(
      checkInputs,
      Number(settings.targetFpyPct || 98)
    )
    const spcRows = QualityAnalyticsEngine.computeSpcCapability(checkInputs)
    const supplierScorecards = QualityAnalyticsEngine.computeSupplierScorecards(alertInputs)
    const paretoRows = QualityAnalyticsEngine.computeRootCausePareto(alertInputs)

    return {
      settings,
      stageMetrics,
      spcRows,
      supplierScorecards,
      paretoRows,
      totalAlerts: alerts.length,
      openAlerts: alerts.filter((a) => a.stage !== 'solved').length,
    }
  }
}

export const qualityEnterpriseService = new QualityEnterpriseService()
export default qualityEnterpriseService
