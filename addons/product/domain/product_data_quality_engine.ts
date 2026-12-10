/**
 * Oracle Fusion Cloud Product Hub — Deterministic 4-Dimension Product Data Quality Engine.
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
        message: 'Temel ölçü birimi (UoM) atanmamış.',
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
        message: 'Fiziksel ürünün birim maliyeti girilmemiş.',
        severity: 'warning',
      })

    if (subject.description && subject.description.trim().length >= 10) commercialPts += 7
    else
      issues.push({
        dimension: 'commercial',
        field: 'description',
        message: 'Katalog açıklaması eksik veya çok kısa.',
        severity: 'warning',
      })

    // 3. Identifiers & Barcodes (25 pts)
    let idPts = 0
    if (subject.barcode || subject.gtin || subject.barcodesCount > 0) idPts += 15
    else if (isPhysical)
      issues.push({
        dimension: 'identifiers',
        field: 'barcode',
        message: 'Barkod (EAN/UPC) veya GTIN tanımlanmamış.',
        severity: 'warning',
      })
    else idPts += 15

    if (!isPhysical || (subject.hsCode && subject.hsCode.trim().length >= 4)) idPts += 10
    else
      issues.push({
        dimension: 'identifiers',
        field: 'hs_code',
        message: 'Dış ticaret GTİP / HS kodu eksik.',
        severity: 'warning',
      })

    // 4. Logistics & Procurement (20 pts)
    let logPts = 0
    if (!isPhysical || (subject.weightKg !== null && Number(subject.weightKg) > 0)) logPts += 10
    else
      issues.push({
        dimension: 'logistics',
        field: 'weight_kg',
        message: 'Fiziksel ağırlık (kg) bilgisi girilmemiş.',
        severity: 'warning',
      })

    if (!subject.canBePurchased || subject.suppliersCount > 0) logPts += 10
    else
      issues.push({
        dimension: 'logistics',
        field: 'suppliers',
        message: 'Satın alınabilir ürün için tedarikçi kaydı tanımlanmamış.',
        severity: 'warning',
      })

    const overallScore = Math.min(100, generalPts + commercialPts + idPts + logPts)
    const grade: 'A' | 'B' | 'C' | 'D' =
      overallScore >= 85 ? 'A' : overallScore >= 70 ? 'B' : overallScore >= 50 ? 'C' : 'D'

    return {
      overallScore,
      grade,
      dimensions: {
        general: Math.round((generalPts / 30) * 100),
        commercial: Math.round((commercialPts / 25) * 100),
        identifiers: Math.round((idPts / 25) * 100),
        logistics: Math.round((logPts / 20) * 100),
      },
      issues,
    }
  }
}
