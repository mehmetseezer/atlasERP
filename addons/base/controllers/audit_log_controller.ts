import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import AuditLog from '../models/audit_log.ts'

export default class AuditLogController {
  /**
   * 📜 Merkezi Sistem Günlükleri & Denetim İzi (Audit Log Hub)
   */
  async index({ view, request }: HttpContext) {
    // 1. Filtre Parametreleri
    const searchQuery = request.input('q', '').trim()
    const selectedModule = request.input('module', 'all')
    const selectedAction = request.input('action', 'all')

    // 2. Log Kayıtlarını Çek
    const logs = await audit.search({
      q: searchQuery,
      module: selectedModule,
      action: selectedAction,
      limit: 100,
    })

    // 3. İstatistikler
    const allLogsCount = await AuditLog.query().count('* as total')
    const totalLogs = Number(allLogsCount[0]?.$extras?.total || 0)

    const stats = {
      totalLogs,
      displayedLogs: logs.length,
      modulesCount: 5,
    }

    return view.render('base::audit_logs', {
      logs,
      stats,
      searchQuery,
      selectedModule,
      selectedAction,
    })
  }
}
