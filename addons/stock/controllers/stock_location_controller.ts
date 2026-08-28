import type { HttpContext } from '@adonisjs/core/http'
import StockLocation from '../models/stock_location.ts'

export default class StockLocationController {
  /**
   * Lokasyon ve depo listesi
   */
  async index({ view, request }: HttpContext) {
    const q = request.input('q', '').trim()

    let query = StockLocation.query().orderBy('id', 'asc')

    if (q) {
      query = query.where((builder) => {
        builder.whereILike('name', `%${q}%`).orWhereILike('code', `%${q}%`)
      })
    }

    const rawLocations = await query

    const locations = rawLocations.map((l) => ({
      id: l.id,
      name: l.name,
      code: l.code,
      type: l.type,
      typeName: l.type === 'internal' ? 'Dahili Depo' : (l.type === 'customer' ? 'Müşteri Lokasyonu' : (l.type === 'supplier' ? 'Tedarikçi Giriş' : 'Envanter')),
    }))

    return view.render('stock::locations_list', { locations, searchQuery: q })
  }

  /**
   * Yeni depo/lokasyon formu
   */
  async create({ view }: HttpContext) {
    return view.render('stock::locations_form', { location: null })
  }

  /**
   * Yeni lokasyon kaydet
   */
  async store({ request, response, session }: HttpContext) {
    const name = request.input('name', '').trim()
    const code = request.input('code', '').trim().toUpperCase()
    const type = request.input('type', 'internal')

    if (!name || !code) {
      session.flash('error', 'Depo adı ve depo kodu zorunludur.')
      return response.redirect().back()
    }

    const location = await StockLocation.create({
      name,
      code,
      type: type as any,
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
   * Lokasyon güncelle
   */
  async update({ request, params, response, session }: HttpContext) {
    const location = await StockLocation.find(params.id)

    if (!location) {
      session.flash('error', 'Güncellenecek lokasyon bulunamadı.')
      return response.redirect('/stock/locations')
    }

    const name = request.input('name', '').trim()
    const code = request.input('code', '').trim().toUpperCase()
    const type = request.input('type', 'internal')

    if (!name || !code) {
      session.flash('error', 'Depo adı ve kodu boş bırakılamaz.')
      return response.redirect().back()
    }

    location.name = name
    location.code = code
    location.type = type as any
    await location.save()

    session.flash('success', `${location.name} lokasyonu güncellendi.`)
    return response.redirect('/stock/locations')
  }

  /**
   * Lokasyon sil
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

    session.flash('success', `${name} lokasyonu silindi.`)
    return response.redirect('/stock/locations')
  }
}
