import Uom from '../models/uom.ts'

class UomService {
  /**
   * Dimensional-safe UoM conversion engine.
   * Refuses conversion across incompatible UoM categories (e.g. kg -> metre).
   */
  async convertQty(qty: number, fromUomId: number, toUomId: number): Promise<number> {
    if (fromUomId === toUomId) return qty
    const [fromUom, toUom] = await Promise.all([Uom.find(fromUomId), Uom.find(toUomId)])
    if (!fromUom || !toUom) {
      throw new Error('Dönüştürülecek ölçü birimi bulunamadı.')
    }
    if (fromUom.categoryId !== toUom.categoryId) {
      throw new Error(
        `Farklı boyutlardaki birimler dönüştürülemez: "${fromUom.name}" → "${toUom.name}".`
      )
    }

    const toRef = (val: number, u: Uom) => {
      const f = Number(u.factor || 1)
      if (u.uomType === 'bigger') return val * f
      if (u.uomType === 'smaller') return f > 0 ? val / f : val
      return val
    }

    const fromRef = (val: number, u: Uom) => {
      const f = Number(u.factor || 1)
      if (u.uomType === 'bigger') return f > 0 ? val / f : val
      if (u.uomType === 'smaller') return val * f
      return val
    }

    const refQty = toRef(qty, fromUom)
    const result = fromRef(refQty, toUom)
    const precision = Number(toUom.rounding || 0.01)
    return precision > 0 ? Math.round(result / precision) * precision : result
  }
}

export default new UomService()
