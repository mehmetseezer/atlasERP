import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import type { AddonManager } from '../../../app/core/addons/manager.ts'
import AuditLog from '../models/audit_log.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'

export default class AuditLogController {
  /**
   * 📜 Merkezi Sistem Günlükleri & Denetim İzi (Audit Log Hub)
   * 100% Dinamik: Modül isimleri, renkleri ve ikonları manifest.json tanımlarından otomatik üretilir.
   */
  async index({ view, request }: HttpContext) {
    // 1. Filtre Parametreleri
    const searchQuery = request.input('q', '').trim()
    const selectedModule = request.input('module', 'all')
    const selectedAction = request.input('action', 'all')

    // 2. Modül Yöneticisinden Tüm Aktif/Mevcut Modülleri ve Meta Bilgilerini Al
    const addonManager = (await app.container.make('addon.manager')) as AddonManager
    const allAddons = addonManager.getAllDescriptors()

    const moduleMap = new Map(
      allAddons.map((d) => [
        d.manifest.slug,
        {
          slug: d.manifest.slug,
          name: d.manifest.name,
          icon: d.manifest.icon || 'ti ti-box',
          color: d.manifest.color || '#6366f1',
          active: d.manifest.active,
        },
      ])
    )

    const availableModules = Array.from(moduleMap.values())

    // 3. Log Kayıtlarını Sayfalı Olarak Çek ve Dinamik Meta Bilgileriyle Zenginleştir
    let logQuery = AuditLog.query().orderBy('id', 'desc')
    if (selectedModule && selectedModule !== 'all') {
      logQuery = logQuery.where('module', selectedModule)
    }
    if (selectedAction && selectedAction !== 'all') {
      logQuery = logQuery.where('action', selectedAction)
    }
    if (searchQuery) {
      logQuery = logQuery.where((builder) => {
        builder
          .whereILike('summary', `%${searchQuery}%`)
          .orWhereILike('details', `%${searchQuery}%`)
          .orWhereILike('action', `%${searchQuery}%`)
          .orWhereILike('author', `%${searchQuery}%`)
      })
    }

    const paginatedLogs = await paginateQuery(logQuery, parsePagination(request))

    const logs = paginatedLogs.data.map((log) => {
      const modMeta = moduleMap.get(log.module)
      return {
        id: log.id,
        module: log.module,
        moduleName: modMeta
          ? modMeta.name
          : log.module.charAt(0).toUpperCase() + log.module.slice(1),
        moduleIcon: modMeta?.icon || 'ti ti-box',
        moduleColor: modMeta?.color || '#475569',
        action: log.action,
        summary: log.summary,
        details: log.details,
        entityType: log.entityType,
        entityId: log.entityId,
        author: log.author || 'Sistem',
        dateFormatted: log.createdAt ? log.createdAt.toFormat('yyyy-MM-dd HH:mm:ss') : '—',
      }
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
      pagination: paginatedLogs.meta,
      stats,
      availableModules,
      searchQuery,
      selectedModule,
      selectedAction,
    })
  }
}
