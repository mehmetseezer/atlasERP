import QualityPoint from '../models/quality_point.ts'
import QualityCheck from '../models/quality_check.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export interface QualityGateCheckResult {
  allowed: boolean
  requiresCheck: boolean
  checkStatus?: 'none' | 'pass' | 'fail'
  reason?: string
}

export class QualityGateBlockedException extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'QualityGateBlockedException'
  }
}

/**
 * 🔬 QualityGateService — Odoo Standartlarında Kalite Kapısı & Blokaj Motoru (Quality Gate Policy)
 * Kalite onayı (Pass) verilmeden transfer ve üretim onaylarını backend seviyesinde durdurur.
 */
export class QualityGateService {
  /**
   * 🛡️ Belirli bir transfer veya ürün için kalite kapısını (Quality Gate) denetler.
   * Eğer zorunlu kontrol noktası varsa ve 'pass' verilmemişse hata fırlatır veya durumu döner.
   */
  async enforceTransferGate(
    productId: number,
    operationType: 'receipt' | 'delivery' | 'internal' = 'receipt'
  ): Promise<QualityGateCheckResult> {
    const points = await QualityPoint.query()
      .where('product_id', productId)
      .where('active', true)
      .where((q) => {
        q.where('operation_type', operationType).orWhere('operation_type', 'all' as any)
      })

    if (points.length === 0) {
      return { allowed: true, requiresCheck: false }
    }

    // İlgili ürün için en son kalite muayenesini getir
    const latestCheck = await QualityCheck.query()
      .where('product_id', productId)
      .orderBy('id', 'desc')
      .first()

    if (!latestCheck || latestCheck.status === 'none') {
      const msg = `[Quality Gate Blokajı] Ürün #${productId} için tanımlı Kalite Kontrol Noktası (${points[0].title}) doğrulanmamıştır! Muayene onayı bekleniyor.`
      throw new QualityGateBlockedException(msg)
    }

    if (latestCheck.status === 'fail') {
      const msg = `[Quality Gate Blokajı] Ürün #${productId} kalite muayenesinden geçememiştir (FAIL: ${latestCheck.failureReason || 'Uygunsuzluk'}). Sevk/Kabul yapılamaz!`
      throw new QualityGateBlockedException(msg)
    }

    return {
      allowed: true,
      requiresCheck: true,
      checkStatus: 'pass',
    }
  }

  /**
   * 📋 Ürün için yeni Kalite Muayenesi oluşturur
   */
  async createCheckForProduct(
    productId: number,
    title: string,
    options?: { pointId?: number; operationType?: string }
  ): Promise<QualityCheck> {
    const check = await QualityCheck.create({
      code: `QC-${Date.now().toString().slice(-6)}`,
      productId,
      pointId: options?.pointId || null,
      title,
      operationType: (options?.operationType as any) || 'receipt',
      testType: 'pass_fail',
      status: 'none',
      team: 'IQC',
      inspectorName: 'Sistem Kalite Sorumlusu',
    })

    return check
  }

  /**
   * ✅ Kalite Muayenesine Onay Ver (PASS)
   */
  async passCheck(checkId: number, inspectorName = 'Kalite Denetçisi'): Promise<QualityCheck> {
    const check = await QualityCheck.findOrFail(checkId)
    check.status = 'pass'
    check.inspectorName = inspectorName
    await check.save()

    await audit.log({
      module: 'quality',
      action: 'Kalite Kontrol Onaylandı (PASS)',
      summary: `Muayene #${check.id} (${check.title}) başarıyla onaylandı. Quality Gate açıldı.`,
      entityType: 'quality_check',
      entityId: check.id,
    })

    return check
  }

  /**
   * ❌ Kalite Muayenesini Reddet (FAIL)
   */
  async failCheck(
    checkId: number,
    failureReason: string,
    inspectorName = 'Kalite Denetçisi'
  ): Promise<QualityCheck> {
    const check = await QualityCheck.findOrFail(checkId)
    check.status = 'fail'
    check.failureReason = failureReason
    check.inspectorName = inspectorName
    await check.save()

    await audit.log({
      module: 'quality',
      action: 'Kalite Kontrol Reddedildi (FAIL)',
      summary: `Muayene #${check.id} red aldı. Neden: ${failureReason}. İşlem bloke edildi.`,
      entityType: 'quality_check',
      entityId: check.id,
    })

    return check
  }
}

export const qualityGateService = new QualityGateService()
export default qualityGateService
