import type { HttpContext } from '@adonisjs/core/http'
import HrAdvance from '../models/hr_advance.ts'
import HrBenefit, { type HrBenefitType } from '../models/hr_benefit.ts'
import HrEmployee from '../models/hr_employee.ts'
import HrPayslip from '../models/hr_payslip.ts'
import hrCompensationService from '../services/hr_compensation_service.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'

export default class HrCompensationController {
  /**
   * 💵 Avans & Taksitli Kesinti Yönetimi (/hr/advances)
   */
  async advances({ view }: HttpContext) {
    const [advances, employees] = await Promise.all([
      HrAdvance.query().preload('employee').orderBy('id', 'desc'),
      HrEmployee.query().where('status', 'active').orderBy('name', 'asc'),
    ])
    return view.render('hr::advances', { advances, employees })
  }

  async storeAdvance({ request, response, session, activeCompanyId }: HttpContext) {
    const employeeId = Number(request.input('employee_id'))
    const amount = Number(request.input('amount'))
    const installments = Number(request.input('installments')) || 1

    try {
      await hrCompensationService.requestAdvance({
        employeeId,
        amount,
        installments,
        reason: request.input('reason') || null,
        companyId: activeCompanyId ?? null,
      })
      session.flash('success', 'Avans talebi oluşturuldu.')
    } catch (error: any) {
      session.flash('error', error.message || 'Avans talebi oluşturulamadı.')
    }
    return response.redirect('/hr/advances')
  }

  async approveAdvance({ params, response, session, auth }: HttpContext) {
    try {
      const approver = auth.user?.fullName || auth.user?.email || 'Yönetici'
      await hrCompensationService.approveAdvance(Number(params.id), approver)
      session.flash(
        'success',
        'Avans talebi onaylandı. Taksitler sonraki bordrodan otomatik mahsup edilecek.'
      )
    } catch (error: any) {
      session.flash('error', error.message || 'Avans onaylanamadı.')
    }
    return response.redirect('/hr/advances')
  }

  async rejectAdvance({ params, response, session, auth }: HttpContext) {
    try {
      const approver = auth.user?.fullName || auth.user?.email || 'Yönetici'
      await hrCompensationService.rejectAdvance(Number(params.id), approver)
      session.flash('warning', 'Avans talebi reddedildi.')
    } catch (error: any) {
      session.flash('error', error.message || 'Avans reddedilemedi.')
    }
    return response.redirect('/hr/advances')
  }

  /**
   * 🎁 Yan Haklar & Ek Ödemeler (/hr/benefits)
   */
  async benefits({ view }: HttpContext) {
    const [benefits, employees] = await Promise.all([
      HrBenefit.query().preload('employee').orderBy('id', 'desc'),
      HrEmployee.query().where('status', 'active').orderBy('name', 'asc'),
    ])
    return view.render('hr::benefits', { benefits, employees })
  }

  async storeBenefit({ request, response, session, activeCompanyId }: HttpContext) {
    const employeeId = Number(request.input('employee_id'))
    const title = (request.input('title') || '').trim()
    if (!employeeId || !title) {
      session.flash('error', 'Çalışan ve yan hak başlığı zorunludur.')
      return response.redirect('/hr/benefits')
    }

    await hrCompensationService.createBenefit({
      employeeId,
      benefitType: (request.input('benefit_type') || 'meal') as HrBenefitType,
      title,
      monthlyAmount: Number(request.input('monthly_amount')) || 0,
      currencyCode: request.input('currency_code') || 'TRY',
      isTaxable: request.input('is_taxable') === 'on' || request.input('is_taxable') === 'true',
      companyId: activeCompanyId ?? null,
    })

    session.flash('success', 'Yan hak tanımı kaydedildi.')
    return response.redirect('/hr/benefits')
  }

  async toggleBenefit({ params, response, session }: HttpContext) {
    const benefit = await HrBenefit.find(Number(params.id))
    if (benefit) {
      benefit.isActive = !benefit.isActive
      await benefit.save()
      session.flash(
        'success',
        `Yan hak durumu "${benefit.isActive ? 'Aktif' : 'Pasif'}" olarak güncellendi.`
      )
    }
    return response.redirect('/hr/benefits')
  }

  /**
   * 🏦 Banka Maaş Ödeme Listesi (IBAN CSV Export)
   */
  async exportBankPaymentList({ request, response }: HttpContext) {
    const year = Number(request.input('year')) || new Date().getFullYear()
    const month = Number(request.input('month')) || new Date().getMonth() + 1
    const periodLabel = `${year}-${String(month).padStart(2, '0')}`

    const payslips = await HrPayslip.query()
      .where('period', periodLabel)
      .preload('employee')
      .orderBy('id', 'asc')

    const rows = payslips.map((p) => ({
      employeeName: p.employee?.name || '-',
      nationalId: p.employee?.nationalId || '',
      iban: p.employee?.iban || '',
      netSalary: Number(p.netSalary || 0).toFixed(2),
      currency: p.employee?.currencyCode || 'TRY',
      description: `${periodLabel} Maaş Ödemesi`,
    }))

    return sendCsvExport(
      response,
      `banka-maas-listesi-${periodLabel}`,
      [
        { header: 'Ad Soyad', value: (r) => r.employeeName },
        { header: 'TCKN', value: (r) => r.nationalId },
        { header: 'IBAN', value: (r) => r.iban },
        { header: 'Net Ödeme', value: (r) => r.netSalary },
        { header: 'Para Birimi', value: (r) => r.currency },
        { header: 'Açıklama', value: (r) => r.description },
      ],
      rows
    )
  }

  /**
   * 🖨️ Yazdırılabilir Maaş Pusulası (Print / PDF View)
   */
  async printPayslip({ params, view, response, session }: HttpContext) {
    const payslip = await HrPayslip.query()
      .where('id', Number(params.id))
      .preload('employee', (q) => q.preload('department'))
      .first()

    if (!payslip) {
      session.flash('error', 'Bordro kaydı bulunamadı.')
      return response.redirect('/hr/payroll')
    }

    return view.render('hr::payroll/print', { payslip })
  }
}
