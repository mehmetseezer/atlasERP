import { DateTime } from 'luxon'
import type { HttpContext } from '@adonisjs/core/http'
import FinanceEnterpriseService from '../services/finance_enterprise_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class FinanceEnterpriseController {
  private service = new FinanceEnterpriseService()

  private getCompanyId(ctx: HttpContext): number {
    return Number((ctx as any).activeCompany?.id || 1)
  }

  async aging(ctx: HttpContext) {
    const { view, request } = ctx
    const companyId = this.getCompanyId(ctx)
    const rawSide = String(request.input('side') || 'receivable')
    const side: 'receivable' | 'payable' = rawSide === 'payable' ? 'payable' : 'receivable'
    const aging = await this.service.getAgingWorkspace(companyId, side)

    return view.render('invoicing::accounting/aging', {
      aging,
      side,
    })
  }

  async taxReturn(ctx: HttpContext) {
    const { view, request } = ctx
    const companyId = this.getCompanyId(ctx)
    const now = DateTime.now()
    const defaultStart = now.startOf('year').toISODate() || `${now.year}-01-01`
    const defaultEnd = now.endOf('month').toISODate() || now.toISODate() || `${now.year}-12-31`

    const startDate = String(request.input('start_date') || defaultStart)
    const endDate = String(request.input('end_date') || defaultEnd)

    const { summary, docs } = await this.service.getTaxReturnWorkspace(
      companyId,
      startDate,
      endDate
    )

    return view.render('invoicing::accounting/tax_return', {
      summary,
      docs,
      startDate,
      endDate,
    })
  }

  async fiscalPeriods(ctx: HttpContext) {
    const { view, request } = ctx
    const companyId = this.getCompanyId(ctx)
    const currentYear = DateTime.now().year
    const fiscalYear = Number(request.input('year') || currentYear)

    const periods = await this.service.ensureFiscalYearPeriods(companyId, fiscalYear)
    const summary = {
      openCount: periods.filter((p) => p.status === 'open').length,
      onHoldCount: periods.filter((p) => p.status === 'on_hold').length,
      closedCount: periods.filter((p) => p.status === 'closed').length,
    }

    return view.render('invoicing::accounting/fiscal_periods', {
      periods,
      fiscalYear,
      availableYears: [currentYear - 1, currentYear, currentYear + 1],
      summary,
    })
  }

  async updateFiscalPeriodStatus(ctx: HttpContext) {
    const { params, request, response, session, auth } = ctx
    const periodId = Number(params.id)
    const rawStatus = String(request.input('status') || 'open')
    const nextStatus: 'open' | 'on_hold' | 'closed' =
      rawStatus === 'closed' || rawStatus === 'on_hold' ? rawStatus : 'open'
    const actor = auth?.user?.fullName || auth?.user?.email || 'Yönetici'

    const period = await this.service.updatePeriodStatus(periodId, nextStatus, actor)

    await audit.log({
      module: 'invoicing',
      action: 'Mali Dönem Durumu Güncellendi',
      summary: `${period.name} dönemi "${nextStatus}" durumuna alındı.`,
      entityType: 'account_fiscal_period',
      entityId: period.id,
    })

    session.flash('success', `${period.name} mali dönemi güncellendi.`)
    return response.redirect(`/invoicing/fiscal-periods?year=${period.fiscalYear}`)
  }
}
