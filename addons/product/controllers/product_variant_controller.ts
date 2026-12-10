import type { HttpContext } from '@adonisjs/core/http'
import ProductTemplate from '../models/product_template.ts'
import ProductVariant from '../models/product_variant.ts'
import productVariantService from '../application/product_variant_service.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'

export default class ProductVariantController {
  async index({ view, request, response }: HttpContext) {
    const searchQuery = String(request.input('q', '') || '').trim()
    let query = ProductVariant.query()
      .preload('product', (pq) => pq.preload('category'))
      .orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((b) => {
        b.whereILike('combination_name', `%${searchQuery}%`)
          .orWhereILike('sku', `%${searchQuery}%`)
          .orWhereILike('barcode', `%${searchQuery}%`)
      })
    }

    if (request.input('export') === 'csv') {
      const rows = await query
      return sendCsvExport(
        response,
        'urun-varyantlari',
        [
          { header: 'ID', value: (v) => v.id },
          { header: 'Varyant', value: (v) => v.combinationName },
          { header: 'Ana Ürün', value: (v) => (v.product ? v.product.name : '') },
          { header: 'SKU', value: (v) => v.sku || '' },
          { header: 'Barkod', value: (v) => v.barcode || '' },
          { header: 'Fiyat Farkı', value: (v) => Number(v.priceExtra || 0) },
          { header: 'Stok', value: (v) => Number(v.onHand || 0) },
        ],
        rows
      )
    }

    const paginated = await paginateQuery(query, parsePagination(request))
    return view.render('product::variants', {
      variants: paginated.data,
      pagination: paginated.meta,
      searchQuery,
    })
  }

  async generate({ params, request, response, session }: HttpContext) {
    const product = await ProductTemplate.find(Number(params.id))
    if (!product) return response.redirect('/product')

    const allInputs = request.all()
    const groups: string[][] = []
    for (const key of Object.keys(allInputs)) {
      if (key.startsWith('attr_')) {
        const val = allInputs[key]
        const arr = Array.isArray(val) ? val.filter(Boolean) : val ? [String(val)] : []
        if (arr.length > 0) groups.push(arr)
      }
    }

    if (groups.length === 0) {
      session.flash('error', 'Varyant türetmek için en az bir nitelik değeri seçin.')
      return response.redirect(`/product/${product.id}`)
    }

    try {
      const count = await productVariantService.generateFromAttributes(product, groups)
      session.flash('success', `${count} adet yeni varyant kombinasyonu oluşturuldu.`)
    } catch (err) {
      session.flash('error', err instanceof Error ? err.message : 'Varyant üretilemedi.')
    }
    return response.redirect(`/product/${product.id}`)
  }

  async add({ params, request, response, session }: HttpContext) {
    const product = await ProductTemplate.find(Number(params.id))
    if (!product) return response.redirect('/product')

    try {
      const v = await productVariantService.addVariant(product, {
        combinationName: String(request.input('combination_name', '')),
        sku: request.input('sku'),
        barcode: request.input('barcode'),
        priceExtra: Number(request.input('price_extra')) || 0,
        costExtra: Number(request.input('cost_extra')) || 0,
        onHand: Math.max(0, Number(request.input('on_hand')) || 0),
      })
      session.flash('success', `"${v.combinationName}" varyantı eklendi.`)
    } catch (err) {
      session.flash('error', err instanceof Error ? err.message : 'Varyant eklenemedi.')
    }
    return response.redirect(`/product/${product.id}`)
  }

  async update({ params, request, response, session }: HttpContext) {
    const variant = await ProductVariant.find(Number(params.id))
    if (!variant) return response.redirect().back()

    await productVariantService.updateVariant(variant, {
      sku:
        request.input('sku') !== undefined
          ? String(request.input('sku')).trim() || null
          : undefined,
      barcode:
        request.input('barcode') !== undefined
          ? String(request.input('barcode')).trim() || null
          : undefined,
      priceExtra:
        request.input('price_extra') !== undefined
          ? Number(request.input('price_extra')) || 0
          : undefined,
      onHand:
        request.input('on_hand') !== undefined
          ? Math.max(0, Number(request.input('on_hand')) || 0)
          : undefined,
    })

    session.flash('success', `"${variant.combinationName}" güncellendi.`)
    return response.redirect().back()
  }

  async destroy({ params, response, session }: HttpContext) {
    const variant = await ProductVariant.find(Number(params.id))
    if (variant) {
      const name = await productVariantService.destroyVariant(variant)
      session.flash('info', `"${name}" varyantı silindi.`)
    }
    return response.redirect().back()
  }
}
