import AuditLog from '../../models/audit_log.ts'

export interface LogPayload {
  module:
    | 'sales'
    | 'product'
    | 'stock'
    | 'contacts'
    | 'purchase'
    | 'invoicing'
    | 'crm'
    | 'mrp'
    | 'hr'
    | 'project'
    | 'base'
    | string
  action: string // 'Oluşturuldu', 'Güncellendi', 'Onaylandı', 'İptal Edildi', 'Silindi', 'Ayar Değişikliği', 'Aşama Değişti'
  summary?: string // Tek satır insan tarafından okunabilir özet
  description?: string // summary alternatifi
  details?: string | null // Esnek serbest metin açıklama / diff / JSON string
  entityType?: string | null // 'sales_order', 'product', 'contact', 'stock_location', 'settings', 'project', 'project_task' vb.
  entityId?: number | null
  recordId?: number | null
  author?: string
  userId?: number | null
  ipAddress?: string | null
}

export interface AuditSearchParams {
  q?: string
  module?: string
  action?: string
  limit?: number
}

/**
 * 📜 AuditService — Atlas ERP Çekirdek Sistem Günlük & Değişiklik Takip Motoru
 * Tek bir merkezden tüm modüllerin aktivitelerini esnek string detaylarla kaydeder.
 */
export class AuditService {
  /**
   * ✍️ Sisteme yeni bir log / denetim kaydı ekler
   */
  async log(payload: LogPayload): Promise<AuditLog | null> {
    try {
      return await AuditLog.create({
        module: payload.module || 'base',
        action: payload.action,
        summary: payload.summary || payload.description || `${payload.module} ${payload.action}`,
        details: payload.details ? String(payload.details) : payload.description || null,
        entityType: payload.entityType || payload.module || null,
        entityId: payload.entityId
          ? Number(payload.entityId)
          : payload.recordId
            ? Number(payload.recordId)
            : null,
        userId: payload.userId ? Number(payload.userId) : null,
        author: payload.author || 'Sistem Yöneticisi',
        ipAddress: payload.ipAddress || null,
      })
    } catch (error) {
      console.warn('[atlas:audit] Log kaydı oluşturulurken hata:', error)
      return null
    }
  }

  /**
   * 📋 Belirli bir kayda (örneğin Sipariş #5 veya Ürün #12) ait logları döner
   */
  async getForEntity(entityType: string, entityId: number, limit = 20): Promise<AuditLog[]> {
    return await AuditLog.query()
      .where('entity_type', entityType)
      .where('entity_id', entityId)
      .orderBy('id', 'desc')
      .limit(limit)
  }

  /**
   * 📦 Belirli bir modüle (örneğin Satış veya Stok) ait son logları döner
   */
  async getForModule(module: string, limit = 15): Promise<AuditLog[]> {
    return await AuditLog.query().where('module', module).orderBy('id', 'desc').limit(limit)
  }

  /**
   * 👤 Belirli bir kullanıcıya ait son hareketleri döner
   */
  async getForUser(userId: number, limit = 20): Promise<AuditLog[]> {
    return await AuditLog.query().where('user_id', userId).orderBy('id', 'desc').limit(limit)
  }

  /**
   * 🔍 Gelişmiş arama ve filtreleme ile tüm logları listeler
   */
  async search(params: AuditSearchParams = {}): Promise<AuditLog[]> {
    let query = AuditLog.query().orderBy('id', 'desc')

    if (params.module && params.module !== 'all') {
      query = query.where('module', params.module)
    }

    if (params.action && params.action !== 'all') {
      query = query.where('action', params.action)
    }

    if (params.q) {
      const q = params.q.trim()
      query = query.where((builder) => {
        builder
          .whereILike('summary', `%${q}%`)
          .orWhereILike('details', `%${q}%`)
          .orWhereILike('author', `%${q}%`)
      })
    }

    if (params.limit) {
      query = query.limit(params.limit)
    } else {
      query = query.limit(100)
    }

    return await query
  }
}

export const audit = new AuditService()
export default audit
