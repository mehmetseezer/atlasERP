import type { HttpContext } from '@adonisjs/core/http'
import Bom from '../models/bom.ts'
import BomLine from '../models/bom_line.ts'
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
    const productQty = Number(request.input('product_qty')) || 1
    const name = (request.input('name') || '').trim()
    const notes = (request.input('notes') || '').trim()
    const linesInput = request.input('lines', [])

    if (!productId || !name) {
      session.flash('error', 'Lütfen reçete adı ve üretilecek nihai ürünü seçin.')
      return response.redirect().back()
    }

    const code = await mrpService.generateBomReference()

    let createdBomId = 0
    await db.transaction(async (trx) => {
      const bom = new Bom()
      bom.useTransaction(trx)
      bom.code = code
      bom.productId = productId
      bom.productQty = productQty
      bom.name = name
      bom.notes = notes || null
      await bom.save()

      createdBomId = bom.id

      if (Array.isArray(linesInput)) {
        for (const line of linesInput) {
          const compProductId = Number(line.product_id)
          const qty = Number(line.qty) || 1

          if (compProductId > 0 && qty > 0) {
            const compProduct = await ProductTemplate.find(compProductId)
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
      summary: `"${name}" (${code}) ürün reçetesi tanımlandı.`,
      entityType: 'bom',
      entityId: createdBomId,
    })

    session.flash('success', `"${name}" reçetesi başarıyla kaydedildi.`)
    return response.redirect('/mrp/boms')
  }

  /**
   * 🗑️ Reçete Sil
   */
  async destroy({ params, response, session }: HttpContext) {
    const bom = await Bom.find(params.id)
    if (bom) {
      const bomName = bom.name
      await bom.delete()

      await audit.log({
        module: 'mrp',
        action: 'Reçete Silindi',
        summary: `"${bomName}" ürün reçetesi silindi.`,
        entityType: 'bom',
      })

      session.flash('success', `"${bomName}" reçetesi silindi.`)
    }
    return response.redirect('/mrp/boms')
  }
}
