import type { HttpContext } from '@adonisjs/core/http'
import crmService from '../services/crm_service.ts'
import { DEFAULT_CRM_CONFIG } from '../constants.ts'

export default class CrmAnalyticsController {
  /**
   * GET /crm/forecast — Satış Tahmini, Kota, Kaynak Dönüşümü & Kayıp Analizi
   */
  async forecast({ view }: HttpContext) {
    const [stats, forecast, sources, lostReasons] = await Promise.all([
      crmService.calculatePipelineKPIs(),
      crmService.calculateForecastAnalytics(DEFAULT_CRM_CONFIG.monthlyQuota),
      crmService.getSourceAnalytics(),
      crmService.getLostReasonAnalytics(),
    ])

    return view.render('crm::forecast', {
      stats,
      forecast,
      sources,
      lostReasons,
      activeView: 'forecast',
    })
  }
}
