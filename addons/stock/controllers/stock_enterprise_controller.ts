import type { HttpContext } from '@adonisjs/core/http'
import StockEnterpriseService from '../services/stock_enterprise_service.ts'
import { SCRAP_REASON_LABELS, VALUATION_METHOD_LABELS } from '../domain/stock_valuation_engine.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class StockEnterpriseController {
  private service = new StockEnterpriseService()

  private getCompanyId(ctx: HttpContext): number {
    return Number((ctx as any).activeCompany?.id || 1)
  }

  async quants(ctx: HttpContext) {
    const { view, request } = ctx
    const companyId = this.getCompanyId(ctx)
    const tab = String(request.input('tab') || 'all')
    const locationId = request.input('location_id')
      ? Number(request.input('location_id'))
      : undefined

    const data = await this.service.getQuantsWorkspace(companyId, tab, locationId)
    return view.render('stock::quants', {
      ...data,
      activeTab: tab,
      selectedLocationId: locationId || '',
    })
  }

  async scraps(ctx: HttpContext) {
    const { view, request } = ctx
    const companyId = this.getCompanyId(ctx)
    const status = String(request.input('status') || 'all')
    const data = await this.service.listScraps(companyId, status)

    return view.render('stock::scraps', {
      ...data,
      activeStatus: status,
      reasonLabels: SCRAP_REASON_LABELS,
    })
  }

  async storeScrap(ctx: HttpContext) {
    const { request, response, session } = ctx
    const companyId = this.getCompanyId(ctx)
    const productId = Number(request.input('product_id'))
    const qty = Number(request.input('qty') || 1)
    const locationId = request.input('location_id') ? Number(request.input('location_id')) : null
    const lotId = request.input('lot_id') ? Number(request.input('lot_id')) : null
    const reasonCode = String(request.input('reason_code') || 'damaged')
    const rawNotes = request.input('notes')
    const notes = rawNotes && String(rawNotes).trim() ? String(rawNotes).trim() : null

    if (!productId || qty <= 0) {
      session.flash('error', 'Lütfen geçerli bir ürün ve miktar girin.')
      return response.redirect('/stock/scraps')
    }

    const scrap = await this.service.createScrap({
      companyId,
      productId,
      locationId,
      lotId,
      qty,
      reasonCode,
      notes,
    })

    await audit.log({
      module: 'stock',
      action: 'Hurda Kaydı Oluşturuldu',
      summary: `${scrap.ref} hurda/fire kaydı taslak olarak açıldı.`,
      entityType: 'stock_scrap',
      entityId: scrap.id,
    })

    session.flash('success', `${scrap.ref} hurda kaydı oluşturuldu.`)
    return response.redirect('/stock/scraps')
  }

  async validateScrap(ctx: HttpContext) {
    const { params, response, session, auth } = ctx
    const scrapId = Number(params.id)
    const validatorName = auth?.user?.fullName || auth?.user?.email || 'Yönetici'

    const scrap = await this.service.validateScrap(scrapId, validatorName)

    await audit.log({
      module: 'stock',
      action: 'Hurda Onaylandı',
      summary: `${scrap.ref} onaylanarak stoktan düşüldü.`,
      entityType: 'stock_scrap',
      entityId: scrap.id,
    })

    session.flash('success', `${scrap.ref} onaylandı ve stok düşümü işlendi.`)
    return response.redirect('/stock/scraps')
  }

  async valuation(ctx: HttpContext) {
    const { view, request } = ctx
    const companyId = this.getCompanyId(ctx)
    const abc = String(request.input('abc') || 'all')
    const data = await this.service.getValuationWorkspace(companyId, abc)

    return view.render('stock::valuation', {
      ...data,
      activeAbc: abc,
      methodLabels: VALUATION_METHOD_LABELS,
    })
  }
}
