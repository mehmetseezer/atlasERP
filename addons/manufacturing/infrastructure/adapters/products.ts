/** product ve base sözleşmeleri: ürün bilgisi, birim ve çevrim. */
import { AuthorizationError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { GetUom } from '@atlas/addon-base/contracts'
import { ConvertProductQuantity, GetProduct, GetProductByBarcode, type ProductInfoDto } from '@atlas/addon-product/contracts'
import type { ProductInfo, Products } from '../../application/ports.ts'

const explain = (error: unknown) =>
  error instanceof AuthorizationError
    ? new AuthorizationError(__('Üretim işlemleri için rolünüzde "Ürünleri görüntüle" (product.product.read) izni de olmalı.'), { cause: error })
    : error

const toInfo = (p: ProductInfoDto): ProductInfo => ({ variantId: p.variantId, code: p.code, name: p.name, type: p.type, uomCode: p.uomCode, tracking: p.tracking, canBeManufactured: p.canBeManufactured, canBePurchased: p.canBePurchased })

export const products = (bus: () => QueryBus): Products => ({
  async find(variantId) {
    try {
      return toInfo(await bus().ask(GetProduct, { variantId }))
    } catch (error) {
      if (error instanceof NotFoundError) return undefined
      throw explain(error)
    }
  },
  async findByBarcode(barcode) {
    try {
      return toInfo((await bus().ask(GetProductByBarcode, { barcode })).product)
    } catch (error) {
      if (error instanceof NotFoundError) return undefined
      throw explain(error)
    }
  },
  decimals: async (code) => (await bus().ask(GetUom, { code })).rounding,
  async convert(variantId, quantity, from, to) {
    if (from === to) return quantity
    try {
      return (await bus().ask(ConvertProductQuantity, { variantId, quantity, from, to })).quantity
    } catch (error) {
      if (error instanceof ValidationError) throw new ValidationError(__('"{from}" biriminden stok birimine ({to}) çevrim tanımlı değil.', { from, to }), [])
      throw explain(error)
    }
  },
})
