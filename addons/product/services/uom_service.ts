import Uom from '../models/uom.ts'
import UomCategory from '../models/uom_category.ts'

export interface UomConversionResult {
  fromQty: number
  fromUomName: string
  toQty: number
  toUomName: string
  categoryName: string
}

export class UomService {
  /**
   * ⚖️ İki Ölçü Birimi Arasında Çevrim Yapar (Odoo UoM Conversion Engine)
   */
  async convert(qty: number, fromUomId: number, toUomId: number): Promise<number> {
    if (fromUomId === toUomId) {
      return Number(qty)
    }

    const fromUom = await Uom.query().where('id', fromUomId).preload('category').first()
    const toUom = await Uom.query().where('id', toUomId).preload('category').first()

    if (!fromUom || !toUom) {
      throw new Error('Geçersiz ölçü birimi seçildi.')
    }

    if (fromUom.categoryId !== toUom.categoryId) {
      throw new Error(
        `Farklı ölçü birimi kategorileri arasında çevrim yapılamaz: ${fromUom.category?.name || fromUom.categoryId} -> ${toUom.category?.name || toUom.categoryId}`
      )
    }

    const numericQty = Number(qty)

    // 1. Kaynak birimden referans birime çevir
    let referenceQty = numericQty
    const fromFactor = Number(fromUom.factor) || 1

    if (fromUom.uomType === 'reference') {
      referenceQty = numericQty
    } else if (fromUom.uomType === 'bigger') {
      referenceQty = numericQty * fromFactor
    } else if (fromUom.uomType === 'smaller') {
      referenceQty = numericQty / fromFactor
    }

    // 2. Referans birimden hedef birime çevir
    let targetQty = referenceQty
    const toFactor = Number(toUom.factor) || 1

    if (toUom.uomType === 'reference') {
      targetQty = referenceQty
    } else if (toUom.uomType === 'bigger') {
      targetQty = referenceQty / toFactor
    } else if (toUom.uomType === 'smaller') {
      targetQty = referenceQty * toFactor
    }

    const rounding = Number(toUom.rounding) || 0.0001
    // Hassas yuvarlama
    const precision = Math.max(0, -Math.floor(Math.log10(rounding)))
    const rounded = Number(targetQty.toFixed(Math.min(precision + 2, 4)))

    return rounded
  }

  /**
   * 📋 Detaylı Çevrim Raporu
   */
  async convertWithDetails(
    qty: number,
    fromUomId: number,
    toUomId: number
  ): Promise<UomConversionResult> {
    const fromUom = await Uom.query().where('id', fromUomId).preload('category').firstOrFail()
    const toUom = await Uom.query().where('id', toUomId).preload('category').firstOrFail()

    const toQty = await this.convert(qty, fromUomId, toUomId)

    return {
      fromQty: Number(qty),
      fromUomName: fromUom.name,
      toQty,
      toUomName: toUom.name,
      categoryName: fromUom.category?.name || '',
    }
  }

  /**
   * 🏗️ Varsayılan Standart UoM Kategorileri ve Birimlerini Başlatır
   */
  async ensureDefaultUoms(): Promise<void> {
    // 1. Birim / Adet Kategorisi
    let unitCat = await UomCategory.findBy('name', 'Birim / Adet')
    if (!unitCat) {
      unitCat = await UomCategory.create({ name: 'Birim / Adet' })
      await Uom.createMany([
        {
          categoryId: unitCat.id,
          name: 'Adet',
          uomType: 'reference',
          factor: 1.0,
          rounding: 1.0,
          active: true,
        },
        {
          categoryId: unitCat.id,
          name: 'Düzine (12 Adet)',
          uomType: 'bigger',
          factor: 12.0,
          rounding: 1.0,
          active: true,
        },
        {
          categoryId: unitCat.id,
          name: 'Koli (24 Adet)',
          uomType: 'bigger',
          factor: 24.0,
          rounding: 1.0,
          active: true,
        },
        {
          categoryId: unitCat.id,
          name: 'Palet (100 Adet)',
          uomType: 'bigger',
          factor: 100.0,
          rounding: 1.0,
          active: true,
        },
      ])
    }

    // 2. Ağırlık Kategorisi
    let weightCat = await UomCategory.findBy('name', 'Ağırlık')
    if (!weightCat) {
      weightCat = await UomCategory.create({ name: 'Ağırlık' })
      await Uom.createMany([
        {
          categoryId: weightCat.id,
          name: 'Kilogram (kg)',
          uomType: 'reference',
          factor: 1.0,
          rounding: 0.001,
          active: true,
        },
        {
          categoryId: weightCat.id,
          name: 'Gram (g)',
          uomType: 'smaller',
          factor: 1000.0,
          rounding: 0.1,
          active: true,
        },
        {
          categoryId: weightCat.id,
          name: 'Ton (t)',
          uomType: 'bigger',
          factor: 1000.0,
          rounding: 0.0001,
          active: true,
        },
      ])
    }

    // 3. Hacim Kategorisi
    let volumeCat = await UomCategory.findBy('name', 'Hacim')
    if (!volumeCat) {
      volumeCat = await UomCategory.create({ name: 'Hacim' })
      await Uom.createMany([
        {
          categoryId: volumeCat.id,
          name: 'Litre (L)',
          uomType: 'reference',
          factor: 1.0,
          rounding: 0.01,
          active: true,
        },
        {
          categoryId: volumeCat.id,
          name: 'Mililitre (ml)',
          uomType: 'smaller',
          factor: 1000.0,
          rounding: 1.0,
          active: true,
        },
      ])
    }
  }
}

export const uomService = new UomService()
export default uomService
