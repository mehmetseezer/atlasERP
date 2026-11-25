import type { HttpContext } from '@adonisjs/core/http'
import HrPayslip from '../models/hr_payslip.ts'
import HrEmployee from '../models/hr_employee.ts'
import payrollService from '../services/payroll_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'

export default class HrPayrollController {
  /**
   * 📊 Aylık Bordro Listesi & İstatistikler
   */
  async index({ view, request }: HttpContext) {
    const currentMonth = new Date().toISOString().substring(0, 7) // '2026-08'
    const period = request.input('period', currentMonth)

    const payslips = await HrPayslip.query()
      .where('period', period)
      .preload('employee', (eq) => eq.preload('department'))
      .orderBy('id', 'desc')

    const employees = await HrEmployee.query().where('status', 'active').orderBy('name', 'asc')

    // KPI Hesaplamaları
    const totals = payslips.reduce(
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
      payslips,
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
  async generateBatch({ request, response, session }: HttpContext) {
    const currentMonth = new Date().toISOString().substring(0, 7)
    const period = request.input('period', currentMonth)

    const employees = await HrEmployee.query().where('status', 'active')
    let createdCount = 0

    for (const emp of employees) {
      const existing = await HrPayslip.query()
        .where('employee_id', emp.id)
        .where('period', period)
        .first()
      if (!existing) {
        // Örnek brüt maaş kademesi
        let baseGross = 42000
        if (emp.jobTitle?.includes('Mühendis') || emp.jobTitle?.includes('Mimar')) {
          baseGross = 58000
        } else if (emp.jobTitle?.includes('Yönetici') || emp.jobTitle?.includes('Müdür')) {
          baseGross = 65000
        }

        const calc = payrollService.calculate(baseGross)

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
   * ⚡ Çift Taraflı Genel Muhasebe Yevmiye Fişine Aktar (Senior Feature)
   */
  async postToAccounting({ params, response, session }: HttpContext) {
    const payslip = await HrPayslip.query().where('id', params.id).preload('employee').first()
    if (!payslip) {
      session.flash('error', 'Bordro bulunamadı.')
      return response.redirect().back()
    }

    const { default: AccountAccount } = await import('../../invoicing/models/account_account.ts')
    const { default: AccountJournalEntry } =
      await import('../../invoicing/models/account_journal_entry.ts')
    const { default: AccountJournalItem } =
      await import('../../invoicing/models/account_journal_item.ts')

    // Hesapları bul
    const acc770 = await AccountAccount.findBy('code', '770')
    const acc102 = await AccountAccount.findBy('code', '102')

    if (!acc770 || !acc102) {
      session.flash('error', 'Muhasebe hesap planında 770 ve 102 hesapları tanımlı olmalıdır.')
      return response.redirect().back()
    }

    const ref = await generateSequence(AccountJournalEntry, {
      prefix: 'YEV',
      year: new Date().getFullYear(),
      padding: 4,
      column: 'name',
    })

    const today = new Date().toISOString().split('T')[0]

    // Yevmiye Fişi Oluştur
    const entry = await AccountJournalEntry.create({
      name: ref,
      date: today,
      journalType: 'general',
      ref: payslip.code,
      notes: `${payslip.employee?.name || 'Personel'} ${payslip.period} Dönemi Maaş Tahakkuku ve Banka Ödemesi`,
      status: 'posted',
    })

    // Borç 770 (Toplam Maliyet), Alacak 102 (Banka Çıkışı)
    await AccountJournalItem.createMany([
      {
        entryId: entry.id,
        accountId: acc770.id,
        name: `Personel Ücret ve SGK Gideri (${payslip.employee?.name})`,
        debit: payslip.totalCost,
        credit: 0,
      },
      {
        entryId: entry.id,
        accountId: acc102.id,
        name: `Banka Maaş ve Yasal Kesinti Ödemeleri`,
        debit: 0,
        credit: payslip.totalCost,
      },
    ])

    await audit.log({
      module: 'accounting',
      action: 'Bordro Muhasebeleştirildi',
      summary: `[${payslip.code}] bordrosu [${ref}] numaralı yevmiye fişi olarak muhasebeleştirildi.`,
      entityType: 'account_journal_entry',
      entityId: entry.id,
    })

    session.flash(
      'success',
      `[${payslip.code}] bordrosu başarıyla [${ref}] yevmiye kaydına dönüştürüldü.`
    )
    return response.redirect(`/invoicing/journals`)
  }
}
