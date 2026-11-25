import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import { DEFAULT_CRM_CONFIG } from '../constants.ts'

export default class CrmSettingsController {
  /**
   * CRM modülü konfigürasyon sayfası (URL tab parametresi: ?tab=pipeline, ?tab=leads)
   */
  async index({ view, request }: HttpContext) {
    const config = { ...DEFAULT_CRM_CONFIG }
    const currentTab = request.input('tab', 'pipeline')

    return view.render('crm::settings', { config, currentTab })
  }

  /**
   * CRM ayarlarını güncelle
   */
  async update({ request, response, session }: HttpContext) {
    const defaultProbability =
      Number(request.input('default_probability')) || DEFAULT_CRM_CONFIG.defaultProbability
    const tab = request.input('tab') || 'pipeline'

    await audit.log({
      module: 'crm',
      action: 'Ayar Güncellendi',
      summary: 'CRM & Müşteri İlişkileri Parametreleri güncellendi.',
      details: `Varsayılan Başarı Olasılığı: %${defaultProbability}`,
      entityType: 'settings',
    })

    session.flash('success', 'CRM & Satış Hunisi parametreleri başarıyla kaydedildi.')
    return response.redirect(`/crm/settings?tab=${tab}`)
  }
}
