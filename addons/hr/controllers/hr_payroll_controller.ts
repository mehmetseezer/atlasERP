import type { HttpContext } from '@adonisjs/core/http'
import HrPayslip from '../models/hr_payslip.ts'
import HrEmployee from '../models/hr_employee.ts'
import payrollService from '../services/payroll_service.ts'
import hrSettingsService from '../services/hr_settings_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'

export default class HrPayrollController {
  /**
   * 📊 Aylık Bordro Listesi & İstatistikler
   */
  async index({ view, request, response }: HttpContext) {
    const currentMonth = new Date().toISOString().substring(0, 7)
    const period = request.input('period', currentMonth)

    const baseQuery = HrPayslip.query()
      .where('period', period)
      .preload('employee', (eq) => eq.preload('department'))
      .orderBy('id', 'desc')

    if (request.input('export') === 'csv') {
      const allPayslips = await baseQuery
      return sendCsvExport(
        response,
        `bordro_${period}`,
        [
          { header: 'Bordro No', value: (p) => p.code },
          { header: 'Dönem', value: (p) => p.period },
          { header: 'Personel', value: (p) => p.employee?.name || '' },
          { header: 'Departman', value: (p) => p.employee?.department?.name || '' },
          { header: 'Brüt Maaş', value: (p) => Number(p.grossSalary) || 0 },
          { header: 'SGK İşçi', value: (p) => Number(p.sgkWorker) || 0 },
          { header: 'Gelir Vergisi', value: (p) => Number(p.incomeTax) || 0 },
          { header: 'Damga Vergisi', value: (p) => Number(p.stampTax) || 0 },
          { header: 'Net Maaş', value: (p) => Number(p.netSalary) || 0 },
          { header: 'İşveren Toplam Maliyet', value: (p) => Number(p.totalCost) || 0 },
          { header: 'Durum', value: (p) => p.status },
        ],
        allPayslips
      )
    }

    const [paginatedPayslips, allPeriodPayslips, employees] = await Promise.all([
      paginateQuery(baseQuery.clone(), parsePagination(request)),
      HrPayslip.query().where('period', period),
      HrEmployee.query().where('status', 'active').orderBy('name', 'asc'),
    ])

    // KPI Hesaplamaları (tüm dönem üzerinden)
    const totals = allPeriodPayslips.reduce(
      (acc, p) => {
        acc.gross += Number(p.grossSalary || 0)
        acc.net += Number(p.netSalary || 0)
        acc.taxes += Number(p.incomeTax || 0) + Number(p.stampTax || 0)
        acc.sgk +=
          Number(p.sgkWorker || 0) +
          Number(p.unemploymentWorker || 0) +
          Number(p.sgkEmployer || 0) +
          Number(p.unemploymentEmployer || 0)
        acc.totalCost += Number(p.totalCost || 0)
        return acc
      },
      { gross: 0, net: 0, taxes: 0, sgk: 0, totalCost: 0 }
    )

    return view.render('hr::payroll/index', {
      payslips: paginatedPayslips.data,
      pagination: paginatedPayslips.meta,
      period,
      employees,
      totals,
    })
  }

  /**
   * 📄 Bordro Pusulası Detay & Yazdırma Görünümü
   */
  async show({ view, params }: HttpContext) {
    const payslip = await HrPayslip.query()
      .where('id', params.id)
      .preload('employee', (eq) => eq.preload('department'))
      .firstOrFail()

    return view.render('hr::payroll/show', {
      payslip,
    })
  }

  /**
   * ⚡ Tüm Aktif Çalışanlar İçin Toplu Bordro Üret (Generate Batch)
   */
  async generateBatch({ request, response, session, activeCompanyId }: HttpContext) {
    const currentMonth = new Date().toISOString().substring(0, 7)
    const period = request.input('period', currentMonth)
    const config = await hrSettingsService.getConfig(activeCompanyId ?? null)

    const employees = await HrEmployee.query().where('status', 'active')
    let createdCount = 0

    for (const emp of employees) {
      const existing = await HrPayslip.query()
        .where('employee_id', emp.id)
        .where('period', period)
        .first()
      if (!existing) {
        // Çalışanın sözleşme brüt maaşını kullan; tanımlı değilse unvan bazlı fallback
        let baseGross = Number(emp.baseSalary) || 0
        if (baseGross <= 0) {
          baseGross = 42000
          if (emp.jobTitle?.includes('Mühendis') || emp.jobTitle?.includes('Mimar')) {
            baseGross = 58000
          } else if (emp.jobTitle?.includes('Yönetici') || emp.jobTitle?.includes('Müdür')) {
            baseGross = 65000
          }
        }

        const calc = payrollService.calculate({
          baseSalary: baseGross,
          overtimeMultiplier: config.overtimeMultiplier,
          weeklyWorkHours: config.weeklyWorkHours,
        })

        const ref = await generateSequence(HrPayslip, {
          prefix: `PAY-${period.replace('-', '')}`,
          padding: 4,
          column: 'code',
        })

        await HrPayslip.create({
          code: ref,
          employeeId: emp.id,
          period,
          grossSalary: calc.grossSalary,
          sgkWorker: calc.sgkWorker,
          unemploymentWorker: calc.unemploymentWorker,
          incomeTax: calc.incomeTax,
          stampTax: calc.stampTax,
          netSalary: calc.netSalary,
          sgkEmployer: calc.sgkEmployer,
          unemploymentEmployer: calc.unemploymentEmployer,
          totalCost: calc.totalCost,
          bonusAmount: calc.bonusAmount,
          deductionAmount: calc.deductionAmount,
          overtimeHours: calc.overtimeHours,
          overtimeAmount: calc.overtimeAmount,
          status: 'draft',
          notes: `${period} dönemi otomatik maaş bordro tahakkuku.`,
        })

        createdCount++
      }
    }

    await audit.log({
      module: 'hr',
      action: 'Toplu Bordro Üretildi',
      summary: `[${period}] dönemi için ${createdCount} adet personel bordrosu oluşturuldu.`,
      entityType: 'hr_payslip',
    })

    session.flash(
      'success',
      `[${period}] dönemi için ${createdCount} personelin bordro hesaplaması tamamlandı.`
    )
    return response.redirect(`/hr/payroll?period=${period}`)
  }

  /**
   * ➕ Tekil Bordro Hesabı Kaydet
   */
  async storeSingle({ request, response, session }: HttpContext) {
    const employeeId = Number(request.input('employee_id'))
    const period = request.input('period')
    const grossSalary = Number(request.input('gross_salary'))

    if (!employeeId || !period || grossSalary <= 0) {
      session.flash('error', 'Lütfen personel, dönem ve geçerli bir brüt maaş tutarı giriniz.')
      return response.redirect().back()
    }

    const existing = await HrPayslip.query()
      .where('employee_id', employeeId)
      .where('period', period)
      .first()
    if (existing) {
      session.flash('error', 'Bu personel için seçilen dönemde zaten bir bordro kaydı mevcut.')
      return response.redirect().back()
    }

    const calc = payrollService.calculate(grossSalary)
    const ref = await generateSequence(HrPayslip, {
      prefix: `PAY-${period.replace('-', '')}`,
      padding: 4,
      column: 'code',
    })

    const payslip = await HrPayslip.create({
      code: ref,
      employeeId,
      period,
      grossSalary: calc.grossSalary,
      sgkWorker: calc.sgkWorker,
      unemploymentWorker: calc.unemploymentWorker,
      incomeTax: calc.incomeTax,
      stampTax: calc.stampTax,
      netSalary: calc.netSalary,
      sgkEmployer: calc.sgkEmployer,
      unemploymentEmployer: calc.unemploymentEmployer,
      totalCost: calc.totalCost,
      status: 'draft',
      notes: request.input('notes') || null,
    })

    session.flash('success', `[${payslip.code}] bordro kaydı oluşturuldu.`)
    return response.redirect(`/hr/payroll?period=${period}`)
  }

  /**
   * ✅ Bordroyu Onayla
   */
  async confirm({ params, response, session }: HttpContext) {
    const payslip = await HrPayslip.find(params.id)
    if (payslip && payslip.status === 'draft') {
      payslip.status = 'confirmed'
      await payslip.save()

      await audit.log({
        module: 'hr',
        action: 'Bordro Onaylandı',
        summary: `[${payslip.code}] numaralı bordro onaylandı.`,
        entityType: 'hr_payslip',
        entityId: payslip.id,
      })

      session.flash('success', `[${payslip.code}] bordrosu onaylandı.`)
    }
    return response.redirect().back()
  }

  /**
   * 💸 Maaş Ödemesini Tamamla
   */
  async pay({ params, response, session }: HttpContext) {
    const payslip = await HrPayslip.find(params.id)
    if (payslip && payslip.status !== 'paid') {
      payslip.status = 'paid'
      payslip.paymentDate = new Date().toISOString().split('T')[0]
      await payslip.save()

      await audit.log({
        module: 'hr',
        action: 'Maaş Ödemesi Yapıldı',
        summary: `[${payslip.code}] maaş ödemesi bankadan gerçekleştirildi (₺${payslip.netSalary.toLocaleString('tr-TR')}).`,
        entityType: 'hr_payslip',
        entityId: payslip.id,
      })

      session.flash('success', `[${payslip.code}] maaş ödemesi tamamlandı olarak işaretlendi.`)
    }
    return response.redirect().back()
  }

  /**
   * ⚡ Çift Taraflı Genel Muhasebe Yevmiye Fişine Aktar (Atomik + Idempotent)
   */
  async postToAccounting({ params, response, session }: HttpContext) {
    try {
      const { ref, payslip } = await payrollService.postPayslipToAccounting(Number(params.id))
      session.flash(
        'success',
        `[${payslip.code}] bordrosu başarıyla [${ref}] yevmiye kaydına dönüştürüldü.`
      )
      return response.redirect('/invoicing/journals')
    } catch (error) {
      session.flash(
        'error',
        error instanceof Error ? error.message : 'Bordro muhasebeleştirilemedi.'
      )
      return response.redirect().back()
    }
  }
}
