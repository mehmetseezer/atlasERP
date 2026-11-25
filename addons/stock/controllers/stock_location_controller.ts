import type { HttpContext } from '@adonisjs/core/http'
import StockLocation from '../models/stock_location.ts'
import StockMove from '../models/stock_move.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import {
  type StockLocationType,
  STOCK_LOCATION_TYPE_DEFINITIONS,
  isStockLocationType,
  getStockLocationTypeMeta,
} from '../constants.ts'

export default class StockLocationController {
  /**
   * Lokasyon ve depo listesi
   */
  async index({ view, request }: HttpContext) {
    const q = (request.input('q') || '').trim()

    let query = StockLocation.query().orderBy('id', 'asc')

    if (q) {
      query = query.where((builder) => {
        builder.whereILike('name', `%${q}%`).orWhereILike('code', `%${q}%`)
      })
    }

    const rawLocations = await query

    const locations = rawLocations.map((loc) => {
      const meta = getStockLocationTypeMeta(loc.type)
      return {
        id: loc.id,
        name: loc.name,
        code: loc.code,
        type: loc.type,
        typeLabel: meta.label,
        badgeColor: meta.badgeColor,
        icon: meta.icon,
      }
    })

    return view.render('stock::locations_list', {
      locations,
      searchQuery: q,
      locationTypes: STOCK_LOCATION_TYPE_DEFINITIONS,
    })
  }

  /**
   * Yeni lokasyon oluşturma formu
   */
  async create({ view }: HttpContext) {
    return view.render('stock::locations_form', {
      location: null,
      locationTypes: STOCK_LOCATION_TYPE_DEFINITIONS,
    })
  }

  /**
   * Yeni lokasyon kaydet + Otomatik Audit Log
   */
  async store({ request, response, session }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const code = (request.input('code') || '').trim().toUpperCase()
    const rawType = request.input('type')
    const type: StockLocationType = isStockLocationType(rawType) ? rawType : 'internal'

    if (!name || !code) {
      session.flash('error', 'Depo adı ve kodu zorunludur.')
      return response.redirect().back()
    }

    const location = await StockLocation.create({
      name,
      code,
      type,
      active: true,
    })

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'stock',
      action: 'Depo Lokasyonu Eklendi',
      summary: `"${location.name}" (${location.code}) depo lokasyonu oluşturuldu.`,
      details: `Kod: ${location.code}, Tür: ${location.type}`,
      entityType: 'stock_location',
      entityId: location.id,
    })

    session.flash('success', `${location.name} lokasyonu başarıyla oluşturuldu.`)
    return response.redirect('/stock/locations')
  }

  /**
   * Lokasyon düzenleme formu
   */
  async show({ view, params, response, session }: HttpContext) {
    const locId = Number(params.id)
    if (!locId || Number.isNaN(locId)) {
      session.flash('error', 'Geçersiz lokasyon ID.')
      return response.redirect('/stock/locations')
    }

    const location = await StockLocation.find(locId)

    if (!location) {
      session.flash('error', 'Lokasyon bulunamadı.')
      return response.redirect('/stock/locations')
    }

    return view.render('stock::locations_form', {
      location,
      locationTypes: STOCK_LOCATION_TYPE_DEFINITIONS,
    })
  }

  /**
   * Lokasyon güncelle + Otomatik Audit Log
   */
  async update({ request, params, response, session }: HttpContext) {
    const locId = Number(params.id)
    if (!locId || Number.isNaN(locId)) {
      session.flash('error', 'Geçersiz lokasyon ID.')
      return response.redirect('/stock/locations')
    }

    const location = await StockLocation.find(locId)

    if (!location) {
      session.flash('error', 'Güncellenecek lokasyon bulunamadı.')
      return response.redirect('/stock/locations')
    }

    const name = (request.input('name') || '').trim()
    const code = (request.input('code') || '').trim().toUpperCase()
    const rawType = request.input('type')
    const type: StockLocationType =
      rawType && isStockLocationType(rawType)
        ? (rawType as StockLocationType)
        : ((location.type || 'internal') as StockLocationType)

    if (!name || !code) {
      session.flash('error', 'Depo adı ve kodu boş bırakılamaz.')
      return response.redirect().back()
    }

    location.name = name
    location.code = code
    location.type = type
    await location.save()

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'stock',
      action: 'Depo Lokasyonu Güncellendi',
      summary: `"${location.name}" lokasyonu güncellendi.`,
      details: `Kod: ${location.code}, Tür: ${location.type}`,
      entityType: 'stock_location',
      entityId: location.id,
    })

    session.flash('success', `${location.name} lokasyonu güncellendi.`)
    return response.redirect('/stock/locations')
  }

  /**
   * Lokasyon sil + Veri Bütünlüğü Kalkanı + Otomatik Audit Log
   */
  async destroy({ params, response, session }: HttpContext) {
    const locId = Number(params.id)
    if (!locId || Number.isNaN(locId)) {
      session.flash('error', 'Geçersiz lokasyon ID.')
      return response.redirect('/stock/locations')
    }

    const location = await StockLocation.find(locId)

    if (!location) {
      session.flash('error', 'Silinecek lokasyon bulunamadı.')
      return response.redirect('/stock/locations')
    }

    if (
      location.code === 'WH-MAIN' ||
      location.code === 'CUSTOMER-OUT' ||
      location.code === 'SUPPLIER-IN'
    ) {
      session.flash('error', 'Sistem çekirdek depo lokasyonları silinemez.')
      return response.redirect('/stock/locations')
    }

    // 🛡️ Bütünlük Kalkanı: Bu lokasyona bağlı stok hareketi var mı?
    const movesCount = await StockMove.query()
      .where('source_location_id', location.id)
      .orWhere('destination_location_id', location.id)
      .count('* as total')

    const hasMoves = Number(movesCount[0]?.$extras?.total || 0) > 0
    if (hasMoves) {
      session.flash(
        'error',
        `"${location.name}" lokasyonuna ait kayıtlı stok hareketleri bulunduğu için silinemez.`
      )
      return response.redirect('/stock/locations')
    }

    const name = location.name
    await location.delete()

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'stock',
      action: 'Depo Lokasyonu Silindi',
      summary: `"${name}" lokasyonu silindi.`,
      entityType: 'stock_location',
      entityId: locId,
    })

    session.flash('success', `${name} lokasyonu silindi.`)
    return response.redirect('/stock/locations')
  }
}
