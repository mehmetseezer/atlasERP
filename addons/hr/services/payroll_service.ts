import db from '@adonisjs/lucid/services/db'
import { roundMoney } from '../../../app/utils/money.ts'
import { PAYROLL_RATES } from '../constants.ts'
import HrPayslip from '../models/hr_payslip.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'

export interface PayrollCalculationInput {
  baseSalary: number
  bonusAmount?: number
  overtimeHours?: number
  overtimeMultiplier?: number
  weeklyWorkHours?: number
  deductionAmount?: number
}

export interface PayrollCalculation {
  baseSalary: number
  bonusAmount: number
  overtimeHours: number
  overtimeAmount: number
  deductionAmount: number
  grossSalary: number
  sgkWorker: number
  unemploymentWorker: number
  taxBase: number
  incomeTax: number
  stampTax: number
  netSalary: number
  sgkEmployer: number
  unemploymentEmployer: number
  totalCost: number
}

export class PayrollService {
  /**
   * 📊 Standart + Kurumsal Bordro Hesaplaması (Gerçek Maaş + Prim + Fazla Mesai - Kesinti)
   * Oranlar: hr/constants.ts → PAYROLL_RATES (SGK 4/a)
   */
  calculate(grossOrInput: number | PayrollCalculationInput): PayrollCalculation {
    const input: PayrollCalculationInput =
      typeof grossOrInput === 'number' ? { baseSalary: grossOrInput } : grossOrInput

    const baseSalary = Math.max(0, Number(input.baseSalary) || 0)
    const bonusAmount = Math.max(0, Number(input.bonusAmount) || 0)
    const overtimeHours = Math.max(0, Number(input.overtimeHours) || 0)
    const overtimeMultiplier = Math.max(1, Number(input.overtimeMultiplier) || 1.5)
    const weeklyHours = Math.max(1, Number(input.weeklyWorkHours) || 45)
    const monthlyHours = weeklyHours * 4.33
    const hourlyRate = monthlyHours > 0 ? baseSalary / monthlyHours : 0
    const overtimeAmount = roundMoney(overtimeHours * hourlyRate * overtimeMultiplier)
    const deductionAmount = Math.max(0, Number(input.deductionAmount) || 0)

    const gross = roundMoney(baseSalary + bonusAmount + overtimeAmount)
    const sgkWorker = roundMoney(gross * PAYROLL_RATES.SGK_WORKER)
    const unemploymentWorker = roundMoney(gross * PAYROLL_RATES.UNEMPLOYMENT_WORKER)
    const taxBase = roundMoney(gross - (sgkWorker + unemploymentWorker))
    const incomeTax = roundMoney(taxBase * PAYROLL_RATES.INCOME_TAX)
    const stampTax = roundMoney(gross * PAYROLL_RATES.STAMP_TAX)
    const netSalary = roundMoney(
      Math.max(0, gross - (sgkWorker + unemploymentWorker + incomeTax + stampTax) - deductionAmount)
    )

    const sgkEmployer = roundMoney(gross * PAYROLL_RATES.SGK_EMPLOYER)
    const unemploymentEmployer = roundMoney(gross * PAYROLL_RATES.UNEMPLOYMENT_EMPLOYER)
    const totalCost = roundMoney(gross + sgkEmployer + unemploymentEmployer)

    return {
      baseSalary,
      bonusAmount,
      overtimeHours,
      overtimeAmount,
      deductionAmount,
      grossSalary: gross,
      sgkWorker,
      unemploymentWorker,
      taxBase,
      incomeTax,
      stampTax,
      netSalary,
      sgkEmployer,
      unemploymentEmployer,
      totalCost,
    }
  }

  /**
   * ⚡ Atomik & Idempotent Bordro Muhasebeleştirme (Transaction + LockDate + journal_entry_id)
   */
  async postPayslipToAccounting(payslipId: number) {
    const payslip = await HrPayslip.query().where('id', payslipId).preload('employee').first()
    if (!payslip) {
      throw new Error('Bordro bulunamadı.')
    }

    if (payslip.journalEntryId) {
      throw new Error(
        `[${payslip.code}] bordrosu daha önce muhasebeleştirilmiş (Yevmiye #${payslip.journalEntryId}). Çift kayıt engellendi.`
      )
    }

    const { default: AccountAccount } = await import('../../invoicing/models/account_account.ts')
    const { default: AccountJournalEntry } =
      await import('../../invoicing/models/account_journal_entry.ts')
    const { default: AccountJournalItem } =
      await import('../../invoicing/models/account_journal_item.ts')
    const { default: generalLedgerService } =
      await import('../../invoicing/services/general_ledger_service.ts')

    const today = new Date().toISOString().split('T')[0]
    generalLedgerService.assertDateNotLocked(today)

    const [acc770, acc102] = await Promise.all([
      AccountAccount.findBy('code', '770'),
      AccountAccount.findBy('code', '102'),
    ])

    if (!acc770 || !acc102) {
      throw new Error('Muhasebe hesap planında 770 ve 102 hesapları tanımlı olmalıdır.')
    }

    const ref = await generateSequence(AccountJournalEntry, {
      prefix: 'YEV',
      year: new Date().getFullYear(),
      padding: 4,
      column: 'name',
    })

    const entry = await db.transaction(async (trx) => {
      const createdEntry = await AccountJournalEntry.create(
        {
          name: ref,
          date: today,
          journalType: 'general',
          ref: payslip.code,
          notes: `${payslip.employee?.name || 'Personel'} ${payslip.period} Dönemi Maaş Tahakkuku ve Banka Ödemesi`,
          status: 'draft',
          companyId: payslip.employee?.companyId ?? null,
        },
        { client: trx }
      )

      await AccountJournalItem.createMany(
        [
          {
            entryId: createdEntry.id,
            accountId: acc770.id,
            name: `Personel Ücret ve SGK Gideri (${payslip.employee?.name || 'Personel'})`,
            debit: payslip.totalCost,
            credit: 0,
          },
          {
            entryId: createdEntry.id,
            accountId: acc102.id,
            name: 'Banka Maaş ve Yasal Kesinti Ödemeleri',
            debit: 0,
            credit: payslip.totalCost,
          },
        ],
        { client: trx }
      )

      createdEntry.useTransaction(trx)
      createdEntry.status = 'posted'
      await createdEntry.save()

      payslip.useTransaction(trx)
      payslip.journalEntryId = createdEntry.id
      if (payslip.status === 'draft') {
        payslip.status = 'confirmed'
      }
      await payslip.save()

      return createdEntry
    })

    await audit.log({
      module: 'accounting',
      action: 'Bordro Muhasebeleştirildi',
      summary: `[${payslip.code}] bordrosu [${ref}] numaralı yevmiye fişi olarak muhasebeleştirildi.`,
      entityType: 'account_journal_entry',
      entityId: entry.id,
    })

    return { entry, ref, payslip }
  }
}

export default new PayrollService()
