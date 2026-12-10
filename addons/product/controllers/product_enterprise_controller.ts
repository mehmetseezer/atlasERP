import type { HttpContext } from '@adonisjs/core/http'
import ProductTemplate from '../models/product_template.ts'
import ProductSupplierInfo from '../models/product_supplier_info.ts'
import ProductBarcode from '../models/product_barcode.ts'
import UomCategory from '../models/uom_category.ts'
import Uom from '../models/uom.ts'
import Contact from '../../contacts/models/contact.ts'
import { roundMoney } from '../../../app/utils/money.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { validateProductBarcode } from '../domain/barcode_validator.ts'

export default class ProductEnterpriseController {
  /**
   * GET /product/uoms — Ölçü Birimleri (UoM) & Dönüşüm Oranları Yönetimi
   */
  async uoms({ view }: HttpContext) {
    const categories = await UomCategory.query()
      .preload('uoms', (q) => q.orderBy('id', 'asc'))
      .orderBy('id', 'asc')

    const totalUoms = categories.reduce((sum, c) => sum + (c.uoms ? c.uoms.length : 0), 0)

    return view.render('product::uoms', {
      categories,
      totalUoms,
    })
  }

  /**
   * POST /product/uoms — Yeni Ölçü Birimi Ekle
   */
  async storeUom({ request, response, session }: HttpContext) {
    const name = String(request.input('name', '')).trim()
    const categoryId = Number(request.input('category_id'))
    const uomTypeRaw = String(request.input('uom_type', 'bigger')).trim()
    const uomType = uomTypeRaw === 'reference' || uomTypeRaw === 'smaller' ? uomTypeRaw : 'bigger'
    const factor = Math.max(0.0001, Number(request.input('ratio')) || 1)

    if (!name || !categoryId) {
      session.flash('error', 'Birim adı ve kategori zorunludur.')
      return response.redirect('/product/uoms')
    }

    await Uom.create({
      name,
      categoryId,
      uomType,
      factor,
      rounding: 0.01,
      active: true,
    })

    session.flash('success', `"${name}" ölçü birimi eklendi.`)
    return response.redirect('/product/uoms')
  }

  /**
   * POST /product/:id/suppliers — Tedarikçi Fiyat Listesi / SAP Purchasing Info Record Ekle
   */
  async storeSupplierInfo({ params, request, response, session }: HttpContext) {
    const product = await ProductTemplate.find(params.id)
    if (!product) {
      session.flash('error', 'Ürün bulunamadı.')
      return response.redirect('/product')
    }

    const supplierIdRaw = request.input('supplier_id')
    const supplierId = supplierIdRaw ? Number(supplierIdRaw) : null
    let supplierName = String(request.input('supplier_name', '')).trim()

    if (supplierId) {
      const contact = await Contact.find(supplierId)
      if (contact && !supplierName) supplierName = contact.name
    }

    if (!supplierName) {
      session.flash('error', 'Lütfen tedarikçi seçin veya tedarikçi adını girin.')
      return response.redirect(`/product/${product.id}`)
    }

    const isPreferred =
      request.input('is_preferred') === '1' || request.input('is_preferred') === 'on'
    if (isPreferred) {
      await ProductSupplierInfo.query()
        .where('product_id', product.id)
        .update({ is_preferred: false })
    }

    await ProductSupplierInfo.create({
      productId: product.id,
      supplierId,
      supplierName,
      supplierProductCode: String(request.input('supplier_product_code', '')).trim() || null,
      minQty: Math.max(1, Number(request.input('min_qty')) || 1),
      price: Math.max(0, roundMoney(Number(request.input('price')) || 0)),
      currencyCode: String(request.input('currency_code', 'TRY')).trim().toUpperCase() || 'TRY',
      leadTimeDays: Math.max(0, Number(request.input('lead_time_days')) || 3),
      isPreferred,
    })

    await audit.log({
      module: 'product',
      action: 'Tedarikçi Eklendi',
      summary: `${product.name} ürününe tedarikçi fiyat kaydı eklendi: ${supplierName}`,
      entityType: 'product',
      entityId: product.id,
    })

    session.flash('success', `"${supplierName}" tedarikçi fiyat kaydı eklendi.`)
    return response.redirect(`/product/${product.id}`)
  }

  /**
   * POST /product/:id/suppliers/:infoId/delete — Tedarikçi Kaydını Sil
   */
  async destroySupplierInfo({ params, response, session }: HttpContext) {
    const info = await ProductSupplierInfo.query()
      .where('id', params.infoId)
      .where('product_id', params.id)
      .first()
    if (info) {
      await info.delete()
      session.flash('info', 'Tedarikçi fiyat kaydı kaldırıldı.')
    }
    return response.redirect(`/product/${params.id}`)
  }

  /**
   * POST /product/:id/barcodes — Çoklu Barkod / Ambalaj Barkodu Ekle
   */
  async storeBarcode({ params, request, response, session }: HttpContext) {
    const product = await ProductTemplate.find(params.id)
    if (!product) {
      session.flash('error', 'Ürün bulunamadı.')
      return response.redirect('/product')
    }

    const barcode = String(request.input('barcode', '')).trim()
    const barcodeType =
      String(request.input('barcode_type', 'EAN13')).trim().toUpperCase() || 'EAN13'
    if (!barcode) {
      session.flash('error', 'Barkod numarası zorunludur.')
      return response.redirect(`/product/${product.id}`)
    }

    const validation = validateProductBarcode(barcode, barcodeType)
    if (!validation.valid) {
      session.flash('error', validation.reason || 'Geçersiz barkod formatı.')
      return response.redirect(`/product/${product.id}`)
    }

    const duplicate = await ProductBarcode.findBy('barcode', barcode)
    if (duplicate) {
      session.flash('error', `"${barcode}" barkodu sistemde başka bir üründe zaten kayıtlı.`)
      return response.redirect(`/product/${product.id}`)
    }

    await ProductBarcode.create({
      productId: product.id,
      barcode,
      barcodeType,
      uomLabel: String(request.input('uom_label', 'Adet')).trim() || 'Adet',
      packagingQty: Math.max(0.01, Number(request.input('packaging_qty')) || 1),
    })

    session.flash('success', `"${barcode}" ambalaj barkodu eklendi.`)
    return response.redirect(`/product/${product.id}`)
  }

  /**
   * POST /product/:id/barcodes/:barcodeId/delete — Barkod Sil
   */
  async destroyBarcode({ params, response, session }: HttpContext) {
    const row = await ProductBarcode.query()
      .where('id', params.barcodeId)
      .where('product_id', params.id)
      .first()
    if (row) {
      await row.delete()
      session.flash('info', 'Barkod kaydı kaldırıldı.')
    }
    return response.redirect(`/product/${params.id}`)
  }
}
