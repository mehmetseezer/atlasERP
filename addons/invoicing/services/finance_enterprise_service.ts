import { DateTime } from 'luxon'
import Invoice from '../models/invoice.ts'
import AccountFiscalPeriod from '../models/account_fiscal_period.ts'
import InvoicingSetting from '../models/invoicing_setting.ts'
import {
  FinanceAnalyticsEngine,
  TURKISH_MONTH_NAMES,
  type OpenInvoiceInput,
  type TaxInvoiceInput,
} from '../domain/finance_analytics_engine.ts'

export default class FinanceEnterpriseService {
  async getOrCreateSettings(companyId: number): Promise<InvoicingSetting> {
    const cid = companyId || 1
    let settings = await InvoicingSetting.query().where('company_id', cid).first()
    if (!settings) {
      settings = await InvoicingSetting.create({
        companyId: cid,
        defaultTaxRate: 20,
        paymentTermsDays: 30,
        autoPostJournal: true,
        enforceFiscalLock: true,
        lockDate: null,
        einvoiceScenario: 'TICARIFATURA',
        bankReconcileTolerance: 0.5,
        invoicePrefix: 'INV',
        billPrefix: 'BILL',
      })
    }
    return settings
  }

  async updateSettings(companyId: number, input: Record<string, any>): Promise<InvoicingSetting> {
    const settings = await this.getOrCreateSettings(companyId)
    const toBool = (v: any) => v === true || v === 'true' || v === 'on' || v === '1' || v === 1
    const tab = String(input.tab || '')

    if (!tab || tab === 'taxes') {
      if (input.default_tax_rate !== undefined && input.default_tax_rate !== '') {
        settings.defaultTaxRate = Math.max(0, Math.min(100, Number(input.default_tax_rate)))
      }
      if (input.einvoice_scenario) {
        settings.einvoiceScenario = String(input.einvoice_scenario).trim().slice(0, 32)
      }
      settings.autoPostJournal = toBool(input.auto_post_journal)
    }

    if (!tab || tab === 'terms') {
      if (input.payment_terms_days !== undefined && input.payment_terms_days !== '') {
        settings.paymentTermsDays = Math.max(0, Math.min(365, Number(input.payment_terms_days)))
      }
      if (input.bank_reconcile_tolerance !== undefined && input.bank_reconcile_tolerance !== '') {
        settings.bankReconcileTolerance = Math.max(0, Number(input.bank_reconcile_tolerance))
      }
      if (input.invoice_prefix) {
        settings.invoicePrefix = String(input.invoice_prefix).trim().toUpperCase().slice(0, 16)
      }
      if (input.bill_prefix) {
        settings.billPrefix = String(input.bill_prefix).trim().toUpperCase().slice(0, 16)
      }
    }

    if (!tab || tab === 'fiscal') {
      settings.enforceFiscalLock = toBool(input.enforce_fiscal_lock)
      const rawLock = input.lock_date
      settings.lockDate =
        rawLock && String(rawLock).trim() && String(rawLock).trim() !== 'null'
          ? String(rawLock).trim().slice(0, 16)
          : null
    }

    await settings.save()
    return settings
  }

  async getAgingWorkspace(companyId: number, side: 'receivable' | 'payable' = 'receivable') {
    const invoiceType = side === 'payable' ? 'in_invoice' : 'out_invoice'
    const query = Invoice.query()
      .where('type', invoiceType)
      .where('status', 'posted')
      .where('amount_residual', '>', 0)
      .preload('contact')
      .orderBy('due_date', 'asc')

    if (companyId) {
      query.where((q) => q.where('company_id', companyId).orWhereNull('company_id'))
    }

    const invoices = await query
    const inputs: OpenInvoiceInput[] = invoices.map((inv) => ({
      id: inv.id,
      ref: inv.ref,
      contactId: inv.contactId,
      partnerName: inv.contact?.name || `Cari #${inv.contactId}`,
      invoiceDate: inv.invoiceDate,
      dueDate: inv.dueDate,
      totalAmount: Number(inv.totalAmount || 0),
      amountResidual: Number(inv.amountResidual || 0),
    }))

    return FinanceAnalyticsEngine.computeAging(inputs)
  }

  async getTaxReturnWorkspace(companyId: number, startDate: string, endDate: string) {
    const query = Invoice.query()
      .where('status', 'posted')
      .where('invoice_date', '>=', startDate)
      .where('invoice_date', '<=', endDate)
      .preload('contact')
      .orderBy('invoice_date', 'desc')

    if (companyId) {
      query.where((q) => q.where('company_id', companyId).orWhereNull('company_id'))
    }

    const invoices = await query
    const docs: TaxInvoiceInput[] = invoices.map((inv) => ({
      id: inv.id,
      ref: inv.ref,
      type: inv.type,
      partnerName: inv.contact?.name || `Cari #${inv.contactId}`,
      invoiceDate: inv.invoiceDate,
      untaxedAmount: Number(inv.untaxedAmount || 0),
      taxAmount: Number(inv.taxAmount || 0),
      totalAmount: Number(inv.totalAmount || 0),
    }))

    const summary = FinanceAnalyticsEngine.computeTaxReturn(docs)
    return { summary, docs }
  }

  async ensureFiscalYearPeriods(
    companyId: number,
    fiscalYear: number
  ): Promise<AccountFiscalPeriod[]> {
    const cid = companyId || 1
    let periods = await AccountFiscalPeriod.query()
      .where('company_id', cid)
      .where('fiscal_year', fiscalYear)
      .orderBy('period_number', 'asc')

    if (periods.length === 0) {
      for (let month = 1; month <= 12; month++) {
        const start = DateTime.fromObject({ year: fiscalYear, month, day: 1 })
        const end = start.endOf('month')
        await AccountFiscalPeriod.create({
          companyId: cid,
          fiscalYear,
          periodNumber: month,
          name: `${fiscalYear} / ${TURKISH_MONTH_NAMES[month - 1]}`,
          startDate: start.toISODate() || `${fiscalYear}-${String(month).padStart(2, '0')}-01`,
          endDate: end.toISODate() || `${fiscalYear}-${String(month).padStart(2, '0')}-28`,
          status: 'open',
        })
      }
      periods = await AccountFiscalPeriod.query()
        .where('company_id', cid)
        .where('fiscal_year', fiscalYear)
        .orderBy('period_number', 'asc')
    }

    return periods
  }

  async updatePeriodStatus(
    periodId: number,
    nextStatus: 'open' | 'on_hold' | 'closed',
    actorName: string
  ): Promise<AccountFiscalPeriod> {
    const period = await AccountFiscalPeriod.findOrFail(periodId)
    period.status = nextStatus
    if (nextStatus === 'closed' || nextStatus === 'on_hold') {
      period.lockedBy = actorName
      period.lockedAt = DateTime.now()
    } else {
      period.lockedBy = null
      period.lockedAt = null
    }
    await period.save()
    return period
  }
}
