import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import type { AddonManager } from '../../../app/core/addons/manager.ts'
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

    // 2. Modül Yöneticisinden Tüm Aktif/Mevcut Modülleri Dinamik Olarak Al
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    const availableModules = addonManager.getAllDescriptors().map((d) => ({
      slug: d.manifest.slug,
      name: d.manifest.name,
      icon: d.manifest.icon,
      color: d.manifest.color,
      active: d.manifest.active,
    }))

    // 3. Log Kayıtlarını Çek
    const logs = await audit.search({
      q: searchQuery,
      module: selectedModule,
      action: selectedAction,
      limit: 100,
    })

    // 4. İstatistikler
    const allLogsCount = await AuditLog.query().count('* as total')
    const totalLogs = Number(allLogsCount[0]?.$extras?.total || 0)

    const stats = {
      totalLogs,
      displayedLogs: logs.length,
      modulesCount: availableModules.length,
    }

    return view.render('base::audit_logs', {
      logs,
      stats,
      availableModules,
      searchQuery,
      selectedModule,
      selectedAction,
    })
  }
}
