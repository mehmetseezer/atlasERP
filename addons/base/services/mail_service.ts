import nodemailer from 'nodemailer'
import MailSetting from '../models/mail_setting.ts'
import MailLog from '../models/mail_log.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export interface SendMailOptions {
  toEmail: string
  toName?: string
  subject: string
  bodyHtml: string
  eventType?: string
  entityType?: string
  entityId?: number
}

export interface MailInvoicePayload {
  id: number
  ref: string
  invoiceDate: string
  date?: string // invoice.date alias (uyumluluk)
  dueDate?: string | null
  totalAmount: number
  currencySymbol?: string
  contact?: { name?: string; email?: string | null } | null
}

export interface MailSaleOrderPayload {
  id: number
  ref: string
  orderDate?: string
  totalAmount: number
  currencySymbol?: string
  customer?: { name?: string; email?: string | null } | null
}

export interface MailTicketPayload {
  id: number
  ticketNumber: string
  subject: string
  priority?: string
  customerEmail?: string | null
  customerName?: string | null
  contact?: { name?: string; email?: string | null } | null
}

export interface MailLeavePayload {
  id: number
  leaveType: string
  startDate: string
  endDate: string
  days: number
  employee?: { fullName?: string; email?: string | null } | null
}

export class MailService {
  /**
   * ⚙️ E-Posta & SMTP Ayarlarını Getirir (Yoksa Varsayılan Oluşturur)
   */
  async getSettings(): Promise<MailSetting> {
    let settings = await MailSetting.first()
    if (!settings) {
      settings = await MailSetting.create({
        smtpHost: null,
        smtpPort: 587,
        smtpUser: null,
        smtpPassword: null,
        smtpSecure: false,
        fromEmail: 'bilgi@atlas.erp',
        fromName: 'Atlas ERP',
        autoEmailInvoice: true,
        autoEmailSaleOrder: true,
        autoEmailPurchaseOrder: true,
        autoEmailHelpdesk: true,
        autoEmailLeaves: true,
      })
    }
    return settings
  }

  /**
   * 💾 SMTP Ayarlarını Günceller
   */
  async updateSettings(data: Partial<MailSetting>): Promise<MailSetting> {
    const settings = await this.getSettings()
    settings.merge(data)
    await settings.save()

    await audit.log({
      module: 'base',
      action: 'SMTP Ayarları Güncellendi',
      summary: `E-Posta sunucu ayarları ve bildirim tetikleyicileri güncellendi (${settings.fromEmail}).`,
    })

    return settings
  }

  /**
   * 🚀 E-Posta Gönderme Motoru (Canlı SMTP veya Güvenli Geliştirici Günlüğü)
   */
  async send(options: SendMailOptions): Promise<MailLog> {
    const settings = await this.getSettings()
    let status: 'sent' | 'failed' | 'mock_sent' = 'mock_sent'
    let errorMessage: string | null = null

    // SMTP sunucusu tanımlı mı?
    if (settings.smtpHost && settings.smtpUser) {
      try {
        const transporter = nodemailer.createTransport({
          host: settings.smtpHost,
          port: settings.smtpPort,
          secure: settings.smtpSecure,
          auth: {
            user: settings.smtpUser,
            pass: settings.smtpPassword || '',
          },
        })

        await transporter.sendMail({
          from: `"${settings.fromName}" <${settings.fromEmail}>`,
          to: options.toName ? `"${options.toName}" <${options.toEmail}>` : options.toEmail,
          subject: options.subject,
          html: options.bodyHtml,
        })
        status = 'sent'
      } catch (err) {
        status = 'failed'
        errorMessage = (err as Error)?.message || 'SMTP iletim hatası oluştu.'
      }
    } else {
      // SMTP tanımlı değilse güvenli yerel simülasyon (mock_sent)
      status = 'mock_sent'
    }

    const log = await MailLog.create({
      toEmail: options.toEmail,
      toName: options.toName || null,
      subject: options.subject,
      bodyHtml: options.bodyHtml,
      eventType: options.eventType || 'manual',
      entityType: options.entityType || null,
      entityId: options.entityId || null,
      status,
      errorMessage,
    })

    return log
  }

  /**
   * 📧 1. Fatura Kesildiğinde Otomatik Müşteri Bildirimi
   */
  async onInvoicePosted(invoice: MailInvoicePayload): Promise<void> {
    const settings = await this.getSettings()
    if (!settings.autoEmailInvoice) return

    const contact = invoice.contact
    const email = contact?.email
    if (!email) return

    const subject = `Faturanız Hazırlandı: ${invoice.ref} — Atlas ERP`
    const bodyHtml = `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
        <div style="background: #0f172a; padding: 24px; color: #ffffff;">
          <h2 style="margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.5px;">ATLAS ERP</h2>
          <p style="margin: 4px 0 0; font-size: 12px; color: #94a3b8;">Kurumsal Faturalama & Finans Sistemi</p>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6;">
          <h3 style="color: #0f172a; margin-top: 0; font-size: 16px;">Sayın ${contact.name},</h3>
          <p style="font-size: 13px;">Şirketimiz tarafından adınıza <strong>${invoice.ref}</strong> numaralı fatura düzenlenmiştir.</p>
          
          <table style="width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 13px;">
            <tr style="background: #f8fafc; border-bottom: 1px solid #e2e8f0;">
              <td style="padding: 10px; font-weight: bold; color: #64748b;">Fatura No:</td>
              <td style="padding: 10px; font-weight: bold; color: #0f172a;">${invoice.ref}</td>
            </tr>
            <tr style="border-bottom: 1px solid #e2e8f0;">
              <td style="padding: 10px; font-weight: bold; color: #64748b;">Fatura Tarihi:</td>
              <td style="padding: 10px;">${new Date(invoice.invoiceDate ?? invoice.date ?? '').toLocaleDateString('tr-TR')}</td>
            </tr>
            <tr style="background: #f8fafc; border-bottom: 1px solid #e2e8f0;">
              <td style="padding: 10px; font-weight: bold; color: #64748b;">Vade Tarihi:</td>
              <td style="padding: 10px;">${invoice.dueDate ? new Date(invoice.dueDate).toLocaleDateString('tr-TR') : 'Peşin'}</td>
            </tr>
            <tr style="border-bottom: 2px solid #0f172a; background: #fff1f2;">
              <td style="padding: 12px; font-weight: bold; color: #be123c; font-size: 15px;">Toplam Tutar:</td>
              <td style="padding: 12px; font-weight: bold; color: #be123c; font-size: 15px;">₺${Number(invoice.totalAmount).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}</td>
            </tr>
          </table>

          <p style="font-size: 12px; color: #64748b;">Faturanızı ve ödeme durumunuzu <a href="http://localhost:3333/portal/invoices" style="color: #db2777; font-weight: bold; text-decoration: none;">Müşteri Portalı</a> üzerinden dilediğiniz zaman inceleyebilirsiniz.</p>
        </div>
        <div style="background: #f8fafc; padding: 16px 24px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
          Bu e-posta Atlas ERP otomatik bildirim sistemi tarafından gönderilmiştir.
        </div>
      </div>
    `

    await this.send({
      toEmail: email,
      toName: contact.name,
      subject,
      bodyHtml,
      eventType: 'invoice.posted',
      entityType: 'invoice',
      entityId: invoice.id,
    })
  }

  /**
   * 🛒 2. Satış Siparişi Onaylandığında Müşteri Bildirimi
   */
  async onSaleOrderConfirmed(order: MailSaleOrderPayload): Promise<void> {
    const settings = await this.getSettings()
    if (!settings.autoEmailSaleOrder) return

    const contact = order.customer
    const email = contact?.email
    if (!email) return

    const subject = `Siparişiniz Onaylandı: ${order.ref} — Atlas ERP`
    const bodyHtml = `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
        <div style="background: #0f172a; padding: 24px; color: #ffffff;">
          <h2 style="margin: 0; font-size: 20px; font-weight: 800;">ATLAS ERP</h2>
          <p style="margin: 4px 0 0; font-size: 12px; color: #94a3b8;">Sipariş Onayı & Sevkiyat Bildirimi</p>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6;">
          <h3 style="color: #0f172a; margin-top: 0; font-size: 16px;">Sayın ${contact.name},</h3>
          <p style="font-size: 13px;"><strong>${order.ref}</strong> numaralı satış siparişiniz başarıyla onaylanmış olup hazırlık ve sevkiyat sürecine alınmıştır.</p>
          
          <div style="background: #f8fafc; padding: 16px; border-radius: 12px; border: 1px solid #e2e8f0; margin: 20px 0;">
            <div style="font-size: 13px; font-weight: bold; color: #0f172a; margin-bottom: 8px;">Sipariş Özeti:</div>
            <div style="font-size: 12px; color: #64748b;">Sipariş Tutarı: <strong style="color: #0f172a;">${order.currencySymbol || '₺'}${Number(order.totalAmount).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}</strong></div>
            <div style="font-size: 12px; color: #64748b;">Durum: <strong style="color: #10b981;">Onaylandı / Hazırlanıyor</strong></div>
          </div>

          <p style="font-size: 12px; color: #64748b;">Siparişinizin durumunu <a href="http://localhost:3333/portal/orders" style="color: #db2777; font-weight: bold; text-decoration: none;">Müşteri Portalı</a> üzerinden anlık olarak takip edebilirsiniz.</p>
        </div>
        <div style="background: #f8fafc; padding: 16px 24px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
          Bu e-posta Atlas ERP otomatik bildirim sistemi tarafından gönderilmiştir.
        </div>
      </div>
    `

    await this.send({
      toEmail: email,
      toName: contact.name,
      subject,
      bodyHtml,
      eventType: 'sale.confirmed',
      entityType: 'sale_order',
      entityId: order.id,
    })
  }

  /**
   * 🎫 3. Destek Talebi Açıldığında / Çözüldüğünde Müşteri Bildirimi
   */
  async onTicketEvent(ticket: MailTicketPayload, action: 'created' | 'resolved'): Promise<void> {
    const settings = await this.getSettings()
    if (!settings.autoEmailHelpdesk) return

    const email = ticket.customerEmail || ticket.contact?.email
    if (!email) return

    const isResolved = action === 'resolved'
    const subject = isResolved
      ? `Destek Talebiniz Çözüldü: [#${ticket.ticketNumber}] ${ticket.subject} — Atlas Helpdesk`
      : `Destek Talebiniz Alındı: [#${ticket.ticketNumber}] ${ticket.subject} — Atlas Helpdesk`

    const bodyHtml = `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
        <div style="background: ${isResolved ? '#047857' : '#0f172a'}; padding: 24px; color: #ffffff;">
          <h2 style="margin: 0; font-size: 20px; font-weight: 800;">ATLAS HELPDESK</h2>
          <p style="margin: 4px 0 0; font-size: 12px; opacity: 0.8;">Müşteri Destek & Bilet Sistemi</p>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6;">
          <h3 style="color: #0f172a; margin-top: 0; font-size: 16px;">Merhaba ${ticket.customerName || 'Müşterimiz'},</h3>
          <p style="font-size: 13px;">
            ${
              isResolved
                ? `<strong>${ticket.subject}</strong> konulu destek talebiniz müşteri temsilcimiz tarafından çözüme kavuşturulmuştur.`
                : `<strong>${ticket.subject}</strong> konulu destek talebiniz başarıyla alınmış olup teknik ekibimize yönlendirilmiştir.`
            }
          </p>
          
          <div style="background: #f8fafc; padding: 16px; border-radius: 12px; border: 1px solid #e2e8f0; margin: 20px 0;">
            <div style="font-size: 12px; color: #64748b; margin-bottom: 4px;">Talep Konusu: <strong style="color: #0f172a;">${ticket.subject}</strong></div>
            <div style="font-size: 12px; color: #64748b;">Öncelik: <strong style="color: #0f172a;">${ticket.priority?.toUpperCase() || 'NORMAL'}</strong></div>
            <div style="font-size: 12px; color: #64748b;">Durum: <strong style="color: ${isResolved ? '#10b981' : '#3b82f6'};">${isResolved ? 'Çözüldü' : 'İnceleniyor'}</strong></div>
          </div>

          <p style="font-size: 12px; color: #64748b;">Destek biletinizi <a href="http://localhost:3333/portal/tickets" style="color: #db2777; font-weight: bold; text-decoration: none;">Müşteri Portalı</a> üzerinden görüntüleyebilir ve yanıtlayabilirsiniz.</p>
        </div>
        <div style="background: #f8fafc; padding: 16px 24px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
          Bu e-posta Atlas ERP otomatik bildirim sistemi tarafından gönderilmiştir.
        </div>
      </div>
    `

    await this.send({
      toEmail: email,
      toName: ticket.customerName || '',
      subject,
      bodyHtml,
      eventType: `ticket.${action}`,
      entityType: 'helpdesk_ticket',
      entityId: ticket.id,
    })
  }

  /**
   * 🌴 4. İzin Talebi Onaylandığında / Reddedildiğinde Personel Bildirimi
   */
  async onLeaveEvent(
    leave: MailLeavePayload & {
      totalDays?: number
      employee?: { fullName?: string; name?: string; email?: string | null }
    },
    action: 'approved' | 'rejected'
  ): Promise<void> {
    const settings = await this.getSettings()
    if (!settings.autoEmailLeaves) return

    const employee = leave.employee
    const email = employee?.email
    if (!email) return

    const isApproved = action === 'approved'
    const subject = isApproved
      ? `İzin Talebiniz Onaylandı (${leave.totalDays} Gün) — Atlas İK`
      : `İzin Talebiniz Reddedildi — Atlas İK`

    const bodyHtml = `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
        <div style="background: ${isApproved ? '#047857' : '#991b1b'}; padding: 24px; color: #ffffff;">
          <h2 style="margin: 0; font-size: 20px; font-weight: 800;">ATLAS İNSAN KAYNAKLARI</h2>
          <p style="margin: 4px 0 0; font-size: 12px; opacity: 0.8;">İzin ve Hakediş Yönetimi</p>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6;">
          <h3 style="color: #0f172a; margin-top: 0; font-size: 16px;">Sayın ${employee.fullName || employee.name},</h3>
          <p style="font-size: 13px;">
            ${
              isApproved
                ? `<strong>${new Date(leave.startDate).toLocaleDateString('tr-TR')} - ${new Date(leave.endDate).toLocaleDateString('tr-TR')}</strong> tarihleri arasındaki <strong>${leave.totalDays} günlük</strong> ${leave.leaveType || 'Yıllık'} izin talebiniz onaylanmıştır.`
                : `İzin talebiniz yönetim tarafından reddedilmiştir.`
            }
          </p>
        </div>
      </div>
    `

    await this.send({
      toEmail: email,
      toName: employee.fullName || employee.name,
      subject,
      bodyHtml,
      eventType: `leave.${action}`,
      entityType: 'hr_leave',
      entityId: leave.id,
    })
  }
}

export const mailService = new MailService()
export default mailService
