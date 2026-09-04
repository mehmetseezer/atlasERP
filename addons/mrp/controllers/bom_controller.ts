import type { HttpContext } from '@adonisjs/core/http'
import Bom from '../models/bom.ts'
import BomLine from '../models/bom_line.ts'
import ManufacturingOrder from '../models/manufacturing_order.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import mrpService from '../services/mrp_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import db from '@adonisjs/lucid/services/db'

export default class BomController {
  /**
   * 📋 Reçeteler Listesi
   */
  async index({ view }: HttpContext) {
    const boms = await Bom.query().preload('product').preload('lines').orderBy('id', 'desc')
    return view.render('mrp::bom_list', { boms })
  }

  /**
   * ➕ Yeni Reçete Oluşturma Formu
   */
  async create({ view }: HttpContext) {
    const products = await ProductTemplate.query().where('status', 'active').orderBy('name', 'asc')
    return view.render('mrp::bom_form', { bom: null, products })
  }

  /**
   * 💾 Yeni Reçete Kaydet
   */
  async store({ request, response, session }: HttpContext) {
    const rawProductId = Number(request.input('product_id'))
    const productQty = Math.max(0.0001, Number(request.input('product_qty')) || 1)
    const name = (request.input('name') || '').trim()
    const notes = (request.input('notes') || '').trim()
    const rawLines = request.input('lines', [])

    // 🛡️ Dizi veya İndeksli Nesne ({ '0': {...}, '1': {...} }) Dönüştürücüsü
    const linesInput: any[] = Array.isArray(rawLines)
      ? rawLines
      : typeof rawLines === 'object' && rawLines !== null
        ? Object.values(rawLines)
        : []

    if (!rawProductId || Number.isNaN(rawProductId) || rawProductId <= 0 || !name) {
      session.flash('error', 'Lütfen reçete adı ve üretilecek nihai mamulü seçiniz.')
      return response.redirect().back()
    }

    // 🔍 Kalemleri doğrula ve filtrele
    const validLines: Array<{ productId: number; qty: number }> = []
    for (const line of linesInput) {
      if (!line) continue
      const compProductId = Number(line.product_id)
      const qty = Math.max(0.0001, Number(line.qty) || 1)

      if (!Number.isNaN(compProductId) && compProductId > 0 && qty > 0) {
        validLines.push({ productId: compProductId, qty })
      }
    }

    if (validLines.length === 0) {
      session.flash('error', 'Lütfen reçeteye en az bir hammadde / bileşen kalemi ekleyin.')
      return response.redirect().back()
    }

    // 🚀 Toplu Ürün Önbellekleme: SQLite kilitlenmesini önlemek için transaction öncesinde yükle
    const compProductIds = validLines.map((l) => l.productId)
    const compProducts = await ProductTemplate.query().whereIn('id', compProductIds)
    const compMap = new Map(compProducts.map((p) => [p.id, p]))

    let createdBomId = 0
    let createdCode = ''
    await db.transaction(async (trx) => {
      const code = await mrpService.generateBomReference(trx)
      createdCode = code

      const bom = new Bom()
      bom.useTransaction(trx)
      bom.code = code
      bom.productId = rawProductId
      bom.productQty = productQty
      bom.name = name
      bom.notes = notes || null
      await bom.save()

      createdBomId = bom.id

      for (const line of validLines) {
        const compProduct = compMap.get(line.productId)
        const bomLine = new BomLine()
        bomLine.useTransaction(trx)
        bomLine.bomId = bom.id
        bomLine.productId = line.productId
        bomLine.productName = compProduct ? compProduct.name : `Bileşen #${line.productId}`
        bomLine.qty = line.qty
        await bomLine.save()
      }
    })

    await audit.log({
      module: 'mrp',
      action: 'Reçete Oluşturuldu',
      summary: `"${name}" (${createdCode}) ürün reçetesi ${validLines.length} bileşen ile tanımlandı.`,
      entityType: 'bom',
      entityId: createdBomId,
    })

    session.flash('success', `"${name}" (${createdCode}) reçetesi başarıyla kaydedildi.`)
    return response.redirect('/mrp/boms')
  }

  /**
   * 🗑️ Reçete Sil (İlişkisel Bütünlük Kalkanı ile Korunan)
   */
  async destroy({ params, response, session }: HttpContext) {
    const bomId = Number(params.id)
    if (!bomId || Number.isNaN(bomId) || bomId <= 0) {
      session.flash('error', 'Geçersiz reçete ID.')
      return response.redirect('/mrp/boms')
    }

    const bom = await Bom.find(bomId)
    if (!bom) {
      session.flash('error', 'Reçete bulunamadı.')
      return response.redirect('/mrp/boms')
    }

    // 🛡️ İlişkisel Bütünlük Kalkanı: Bu reçeteye bağlı üretim emri var mı?
    const activeMos = await ManufacturingOrder.query().where('bom_id', bom.id).count('* as total')
    const moCount = Number((activeMos[0] as unknown as { total: number })?.total ?? 0)

    if (moCount > 0) {
      session.flash(
        'error',
        `Bu reçete silinemez! Bu reçeteyi kullanan ${moCount} adet üretim emri bulunmaktadır. Önce ilgili emirleri inceleyiniz.`
      )
      return response.redirect('/mrp/boms')
    }

    const bomName = bom.name
    await bom.delete()

    await audit.log({
      module: 'mrp',
      action: 'Reçete Silindi',
      summary: `"${bomName}" (${bom.code}) ürün reçetesi silindi.`,
      entityType: 'bom',
    })

    session.flash('success', `"${bomName}" reçetesi silindi.`)
    return response.redirect('/mrp/boms')
  }
}
