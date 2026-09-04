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
    const productId = Number(request.input('product_id'))
    const productQty = Math.max(1, Number(request.input('product_qty')) || 1)
    const name = (request.input('name') || '').trim()
    const notes = (request.input('notes') || '').trim()
    const linesInput = request.input('lines', [])

    if (!productId || Number.isNaN(productId) || productId <= 0 || !name) {
      session.flash('error', 'Lütfen reçete adı ve üretilecek nihai ürünü seçin.')
      return response.redirect().back()
    }

    // 🚀 Toplu Önbellekleme: SQLite kilitlenmesini önlemek için transaction öncesinde yükle
    let compMap = new Map<number, ProductTemplate>()
    if (Array.isArray(linesInput) && linesInput.length > 0) {
      const compProductIds = linesInput
        .map((l) => Number(l.product_id))
        .filter((id) => !Number.isNaN(id) && id > 0)
      if (compProductIds.length > 0) {
        const compProducts = await ProductTemplate.query().whereIn('id', compProductIds)
        compMap = new Map(compProducts.map((p) => [p.id, p]))
      }
    }

    let createdBomId = 0
    let createdCode = ''
    await db.transaction(async (trx) => {
      const code = await mrpService.generateBomReference(trx)
      createdCode = code

      const bom = new Bom()
      bom.useTransaction(trx)
      bom.code = code
      bom.productId = productId
      bom.productQty = productQty
      bom.name = name
      bom.notes = notes || null
      await bom.save()

      createdBomId = bom.id

      if (Array.isArray(linesInput) && linesInput.length > 0) {
        for (const line of linesInput) {
          const compProductId = Number(line.product_id)
          const qty = Number(line.qty) || 1

          if (!Number.isNaN(compProductId) && compProductId > 0 && qty > 0) {
            const compProduct = compMap.get(compProductId)
            const bomLine = new BomLine()
            bomLine.useTransaction(trx)
            bomLine.bomId = bom.id
            bomLine.productId = compProductId
            bomLine.productName = compProduct ? compProduct.name : `Bileşen #${compProductId}`
            bomLine.qty = qty
            await bomLine.save()
          }
        }
      }
    })

    await audit.log({
      module: 'mrp',
      action: 'Reçete Oluşturuldu',
      summary: `"${name}" (${createdCode}) ürün reçetesi tanımlandı.`,
      entityType: 'bom',
      entityId: createdBomId,
    })

    session.flash('success', `"${name}" reçetesi başarıyla kaydedildi.`)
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
