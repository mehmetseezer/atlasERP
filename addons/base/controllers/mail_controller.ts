import type { HttpContext } from '@adonisjs/core/http'
import mailService from '../services/mail_service.ts'
import MailLog from '../models/mail_log.ts'

export default class MailController {
  /**
   * 📧 E-Posta & SMTP Ayarları ve Giden Kutusu
   */
  async index({ view }: HttpContext) {
    const settings = await mailService.getSettings()
    const logs = await MailLog.query().orderBy('id', 'desc').limit(50)

    const [sentRow, failedRow] = await Promise.all([
      MailLog.query().whereIn('status', ['sent', 'mock_sent']).count('* as count').first(),
      MailLog.query().where('status', 'failed').count('* as count').first(),
    ])

    const triggers = [
      {
        key: 'auto_email_invoice',
        label: 'Fatura Onayı & Tahsilat',
        enabled: Boolean(settings.autoEmailInvoice),
      },
      {
        key: 'auto_email_sale_order',
        label: 'Satış Siparişi Onayı',
        enabled: Boolean(settings.autoEmailSaleOrder),
      },
      {
        key: 'auto_email_purchase_order',
        label: 'Satın Alma Siparişi',
        enabled: Boolean(settings.autoEmailPurchaseOrder),
      },
      {
        key: 'auto_email_helpdesk',
        label: 'Destek Talebi Bildirimleri',
        enabled: Boolean(settings.autoEmailHelpdesk),
      },
      {
        key: 'auto_email_leaves',
        label: 'İK İzin Onay Bildirimleri',
        enabled: Boolean(settings.autoEmailLeaves),
      },
    ]

    return view.render('base::mail/settings', {
      settings,
      logs,
      triggers,
      stats: {
        totalSent: Number(sentRow?.$extras?.count || 0),
        totalFailed: Number(failedRow?.$extras?.count || 0),
      },
    })
  }

  /**
   * 💾 SMTP ve Bildirim Ayarlarını Güncelle
   */
  async update({ request, response, session }: HttpContext) {
    const payload = request.only([
      'smtp_host',
      'smtp_port',
      'smtp_user',
      'smtp_password',
      'from_email',
      'from_name',
    ])

    const autoEmailInvoice =
      request.input('auto_email_invoice') === 'on' || request.input('auto_email_invoice') === true
    const autoEmailSaleOrder =
      request.input('auto_email_sale_order') === 'on' ||
      request.input('auto_email_sale_order') === true
    const autoEmailPurchaseOrder =
      request.input('auto_email_purchase_order') === 'on' ||
      request.input('auto_email_purchase_order') === true
    const autoEmailHelpdesk =
      request.input('auto_email_helpdesk') === 'on' || request.input('auto_email_helpdesk') === true
    const autoEmailLeaves =
      request.input('auto_email_leaves') === 'on' || request.input('auto_email_leaves') === true
    const smtpSecure =
      request.input('smtp_secure') === 'on' || request.input('smtp_secure') === true

    await mailService.updateSettings({
      smtpHost: payload.smtp_host || null,
      smtpPort: Number(payload.smtp_port) || 587,
      smtpUser: payload.smtp_user || null,
      smtpPassword: payload.smtp_password || null,
      smtpSecure,
      fromEmail: payload.from_email || 'bilgi@atlas.erp',
      fromName: payload.from_name || 'Atlas ERP',
      autoEmailInvoice,
      autoEmailSaleOrder,
      autoEmailPurchaseOrder,
      autoEmailHelpdesk,
      autoEmailLeaves,
    })

    session.flash('success', 'E-Posta & Bildirim ayarları başarıyla kaydedildi.')
    return response.redirect().back()
  }

  /**
   * 🧪 Test E-Postası Gönder
   */
  async test({ request, response, session }: HttpContext) {
    const testEmail = request.input('test_email') || 'test@example.com'

    try {
      const log = await mailService.send({
        toEmail: testEmail,
        toName: 'Test Alıcısı',
        subject: 'Atlas ERP — SMTP Test E-Postası',
        bodyHtml: `
          <div style="font-family: Arial, sans-serif; padding: 20px; color: #0f172a;">
            <h2>Atlas ERP E-Posta Sistemi Çalışıyor!</h2>
            <p>Bu e-posta, Atlas ERP SMTP sunucu yapılandırmanızı doğrulamak amacıyla gönderilmiştir.</p>
            <p style="color: #10b981; font-weight: bold;">Tüm sistem bildirimleri başarıyla aktif durumdadır.</p>
          </div>
        `,
        eventType: 'manual',
      })

      if (log.status === 'failed') {
        session.flash('error', `Test gönderimi başarısız: ${log.errorMessage}`)
      } else if (log.status === 'sent') {
        session.flash('success', `Test e-postası başarıyla "${testEmail}" adresine iletildi!`)
      } else {
        session.flash(
          'info',
          `SMTP bilgisi girilmediği için test e-postası Güvenli Geliştirici Günlüğüne (Mock) kaydedildi.`
        )
      }
    } catch (err: unknown) {
      session.flash('error', `Test hatası: ${(err as Error)?.message || 'Bilinmeyen hata'}`)
    }

    return response.redirect().back()
  }
}
