import type { HttpContext } from '@adonisjs/core/http'
import hrAnalyticsService from '../services/hr_analytics_service.ts'

export default class HrAnalyticsController {
  /**
   * 📊 Yönetici İK Analitik Kokpiti (/hr/analytics)
   */
  async index({ view }: HttpContext) {
    const metrics = await hrAnalyticsService.getDashboardMetrics()
    return view.render('hr::analytics', { metrics })
  }
}
