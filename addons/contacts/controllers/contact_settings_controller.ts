import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import contactBpService from '../services/contact_bp_service.ts'

export default class ContactSettingsController {
  /**
   * 5-Tab Dynamics 365 / SAP BP Module Settings (/contacts/settings)
   */
  async index({ view, request }: HttpContext) {
    const config = await contactBpService.getSettings()
    const currentTab = request.input('tab', 'numbering')
    return view.render('contacts::settings', { config, currentTab })
  }

  /**
   * Persist Module Settings into SystemSetting
   */
  async update({ request, response, session }: HttpContext) {
    const tab = request.input('tab', 'numbering')
    const boolVal = (k: string) => request.input(k) === 'on' || request.input(k) === '1'

    if (tab === 'numbering') {
      await contactBpService.saveSettings({
        bpCodePrefix: String(request.input('bp_code_prefix') || 'BP').toUpperCase(),
        autoGenerateBpCode: boolVal('auto_generate_bp_code'),
        defaultPartnerCategory: request.input('default_partner_category') || 'organization',
        defaultCurrency: String(request.input('default_currency') || 'TRY').toUpperCase(),
      })
    } else if (tab === 'tax') {
      await contactBpService.saveSettings({
        requireTaxIdForCompany: boolVal('require_tax_id_for_company'),
        validateTaxCheckDigit: boolVal('validate_tax_check_digit'),
        validateIbanCheckDigit: boolVal('validate_iban_check_digit'),
      })
    } else if (tab === 'risk') {
      await contactBpService.saveSettings({
        defaultCreditLimit: Number(request.input('default_credit_limit') || 0),
        autoHoldOnCreditExceed: boolVal('auto_hold_on_credit_exceed'),
        requireApprovalForActivation: boolVal('require_approval_for_activation'),
      })
    } else if (tab === 'quality') {
      await contactBpService.saveSettings({
        duplicateCheckOnCreate: boolVal('duplicate_check_on_create'),
        minQualityScoreForActive: Number(request.input('min_quality_score_for_active') || 40),
        kycExpiryWarningDays: Number(request.input('kyc_expiry_warning_days') || 30),
      })
    } else if (tab === 'tags') {
      await contactBpService.saveSettings({
        availableTags: String(request.input('available_tags') || '').trim(),
      })
    }

    await audit.log({
      action: 'Ayar Değişikliği',
      module: 'contacts',
      entityType: 'settings',
      summary: `İş Ortakları & Cari parametreleri güncellendi (${tab})`,
      details: JSON.stringify(request.all()),
    })

    session.flash('success', 'İş ortakları ve cari parametreleri kalıcı olarak kaydedildi.')
    return response.redirect(`/contacts/settings?tab=${tab}`)
  }
}
