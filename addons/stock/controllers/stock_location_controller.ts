import type { HttpContext } from '@adonisjs/core/http'
import StockLocation from '../models/stock_location.ts'
import audit from '../../../app/core/audit/audit_service.ts'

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

    const typeLabels: Record<string, string> = {
      internal: 'Dahili Depo',
      customer: 'Müşteri Lokasyonu',
      supplier: 'Tedarikçi Lokasyonu',
      inventory: 'Kayıp / Sayım Lokasyonu',
    }

    const locations = rawLocations.map((loc) => ({
      id: loc.id,
      name: loc.name,
      code: loc.code,
      type: loc.type,
      typeLabel: typeLabels[loc.type] || loc.type,
    }))

    return view.render('stock::locations_list', { locations, searchQuery: q })
  }

  /**
   * Yeni lokasyon oluşturma formu
   */
  async create({ view }: HttpContext) {
    return view.render('stock::locations_form', { location: null })
  }

  /**
   * Yeni lokasyon kaydet + Otomatik Audit Log
   */
  async store({ request, response, session }: HttpContext) {
    const name = (request.input('name') || '').trim()
    const code = (request.input('code') || '').trim().toUpperCase()
    const type = request.input('type', 'internal')

    if (!name || !code) {
      session.flash('error', 'Depo adı ve kodu zorunludur.')
      return response.redirect().back()
    }

    const location = await StockLocation.create({
      name,
      code,
      type: type as any,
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
    const location = await StockLocation.find(params.id)

    if (!location) {
      session.flash('error', 'Lokasyon bulunamadı.')
      return response.redirect('/stock/locations')
    }

    return view.render('stock::locations_form', { location })
  }

  /**
   * Lokasyon güncelle + Otomatik Audit Log
   */
  async update({ request, params, response, session }: HttpContext) {
    const location = await StockLocation.find(params.id)

    if (!location) {
      session.flash('error', 'Güncellenecek lokasyon bulunamadı.')
      return response.redirect('/stock/locations')
    }

    const name = (request.input('name') || '').trim()
    const code = (request.input('code') || '').trim().toUpperCase()
    const type = request.input('type', 'internal')

    if (!name || !code) {
      session.flash('error', 'Depo adı ve kodu boş bırakılamaz.')
      return response.redirect().back()
    }

    location.name = name
    location.code = code
    location.type = type as any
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
   * Lokasyon sil + Otomatik Audit Log
   */
  async destroy({ params, response, session }: HttpContext) {
    const location = await StockLocation.find(params.id)

    if (!location) {
      session.flash('error', 'Silinecek lokasyon bulunamadı.')
      return response.redirect('/stock/locations')
    }

    if (location.id === 1) {
      session.flash('error', 'Varsayılan Ana Depo (Merkez) silinemez.')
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
      entityId: Number(params.id),
    })

    session.flash('success', `${name} lokasyonu silindi.`)
    return response.redirect('/stock/locations')
  }
}
