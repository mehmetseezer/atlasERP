import AuditLog from '../../../addons/base/models/audit_log.ts'

export interface LogPayload {
  entityType: string
  entityId: number
  action: 'create' | 'update' | 'confirm' | 'cancel' | 'delete' | string
  summary: string
  details?: any
  author?: string
}

/**
 * 📜 AuditService — Çekirdek Sistem Günlük & Değişiklik Takip Servisi (Odoo Chatter / Activity Log)
 */
export class AuditService {
  /**
   * Yeni bir aktivite / log kaydı oluşturur
   */
  async log(payload: LogPayload): Promise<AuditLog> {
    const detailsStr = payload.details
      ? typeof payload.details === 'string'
        ? payload.details
        : JSON.stringify(payload.details)
      : null

    return await AuditLog.create({
      entityType: payload.entityType,
      entityId: payload.entityId,
      action: payload.action,
      summary: payload.summary,
      details: detailsStr,
      author: payload.author || 'Sistem Yöneticisi',
    })
  }

  /**
   * Belirli bir kayda (örneğin satış siparişi #5) ait tüm geçmiş aktiviteleri listeler
   */
  async getHistory(entityType: string, entityId: number): Promise<AuditLog[]> {
    return await AuditLog.query()
      .where('entity_type', entityType)
      .where('entity_id', entityId)
      .orderBy('id', 'desc')
  }
}

export default new AuditService()
