/**
 * Oracle Product Hub–inspired Deterministic Product Data Quality Engine.
 * Zero random numbers — every point is backed by an explicit, explainable business rule.
 */

export interface ProductQualitySubject {
  name?: string | null
  internalRef?: string | null
  categoryId?: number | null
  uomId?: number | null
  brand?: string | null
  description?: string | null
  price?: number | null
  cost?: number | null
  taxRate?: number | null
  type?: string | null
  canBeSold?: boolean
  canBePurchased?: boolean
  barcode?: string | null
  gtin?: string | null
  hsCode?: string | null
  weightKg?: number | null
  barcodesCount: number
  suppliersCount: number
}

export interface DataQualityIssue {
  dimension: 'general' | 'commercial' | 'identifiers' | 'logistics'
  field: string
  message: string
  severity: 'error' | 'warning'
}

export interface ProductDataQualityReport {
  overallScore: number
  grade: 'A' | 'B' | 'C' | 'D'
  dimensions: {
    general: number
    commercial: number
    identifiers: number
    logistics: number
  }
  issues: DataQualityIssue[]
}

export class ProductDataQualityEngine {
  static evaluate(subject: ProductQualitySubject): ProductDataQualityReport {
    const issues: DataQualityIssue[] = []
    const isPhysical =
      subject.type !== 'service' &&
      subject.type !== 'software_license' &&
      subject.type !== 'fixed_asset'

    // 1. General Master Data (30 pts)
    let generalPts = 0
    if (subject.name && subject.name.trim().length >= 3) generalPts += 8
    else
      issues.push({
        dimension: 'general',
        field: 'name',
        message: 'Ürün adı eksik veya çok kısa.',
        severity: 'error',
      })

    if (subject.internalRef && subject.internalRef.trim().length >= 2) generalPts += 8
    else
      issues.push({
        dimension: 'general',
        field: 'internal_ref',
        message: 'Benzersiz SKU / dahili referans kodu tanımlanmamış.',
        severity: 'error',
      })

    if (subject.categoryId) generalPts += 6
    else
      issues.push({
        dimension: 'general',
        field: 'category_id',
        message: 'Ürün kategorisi seçilmemiş.',
        severity: 'warning',
      })

    if (subject.uomId) generalPts += 4
    else
      issues.push({
        dimension: 'general',
        field: 'uom_id',
        message: 'Ana ölçü birimi (UoM) atanmamış.',
        severity: 'warning',
      })

    if (subject.brand && subject.brand.trim().length > 0) generalPts += 4
    else
      issues.push({
        dimension: 'general',
        field: 'brand',
        message: 'Marka / üretici bilgisi eksik.',
        severity: 'warning',
      })

    // 2. Commercial & Pricing (25 pts)
    let commercialPts = 0
    const price = Number(subject.price || 0)
    const cost = Number(subject.cost || 0)

    if (!subject.canBeSold || price > 0) commercialPts += 10
    else
      issues.push({
        dimension: 'commercial',
        field: 'price',
        message: 'Satılabilir ürünün satış fiyatı 0 görünüyor.',
        severity: 'error',
      })

    if (!isPhysical || cost > 0) commercialPts += 8
    else
      issues.push({
        dimension: 'commercial',
        field: 'cost',
        message: 'Fiziksel ürünün maliyet fiyatı girilmemiş.',
        severity: 'warning',
      })

    if (!subject.canBeSold || price >= cost) commercialPts += 7
    else
      issues.push({
        dimension: 'commercial',
        field: 'margin',
        message: 'Satış fiyatı maliyetin altında (negatif marj).',
        severity: 'error',
      })

    // 3. Identifiers & Barcodes (20 pts)
    let identifierPts = 0
    const hasBarcode = Boolean(
      (subject.barcode && subject.barcode.trim()) || subject.barcodesCount > 0
    )
    if (!isPhysical || hasBarcode) identifierPts += 14
    else
      issues.push({
        dimension: 'identifiers',
        field: 'barcode',
        message: 'Barkod (EAN-13 / Code128) tanımlanmamış.',
        severity: 'warning',
      })

    if (subject.description && subject.description.trim().length >= 10) identifierPts += 6
    else
      issues.push({
        dimension: 'identifiers',
        field: 'description',
        message: 'Ürün açıklaması boş veya yetersiz.',
        severity: 'warning',
      })

    // 4. Logistics, Supply & Compliance (25 pts)
    let logisticsPts = 0
    if (!subject.canBePurchased || subject.suppliersCount > 0) logisticsPts += 10
    else
      issues.push({
        dimension: 'logistics',
        field: 'suppliers',
        message: 'Satın alınabilir ürün için onaylı tedarikçi kaydı yok.',
        severity: 'warning',
      })

    if (!isPhysical || (subject.hsCode && subject.hsCode.trim().length >= 4)) logisticsPts += 8
    else
      issues.push({
        dimension: 'logistics',
        field: 'hs_code',
        message: 'Dış ticaret / GTİP (HS) kodu girilmemiş.',
        severity: 'warning',
      })

    if (!isPhysical || Number(subject.weightKg || 0) > 0) logisticsPts += 7
    else
      issues.push({
        dimension: 'logistics',
        field: 'weight_kg',
        message: 'Lojistik ağırlık (kg) bilgisi eksik.',
        severity: 'warning',
      })

    const overallScore = Math.min(100, generalPts + commercialPts + identifierPts + logisticsPts)
    const grade: 'A' | 'B' | 'C' | 'D' =
      overallScore >= 85 ? 'A' : overallScore >= 70 ? 'B' : overallScore >= 50 ? 'C' : 'D'

    return {
      overallScore,
      grade,
      dimensions: {
        general: Math.round((generalPts / 30) * 100),
        commercial: Math.round((commercialPts / 25) * 100),
        identifiers: Math.round((identifierPts / 20) * 100),
        logistics: Math.round((logisticsPts / 25) * 100),
      },
      issues,
    }
  }
}
