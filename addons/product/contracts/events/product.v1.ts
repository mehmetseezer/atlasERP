import { defineEvent } from '@atlas/sdk'

/** Yeni varyant (satılabilir/stoklanabilir kalem) oluştu. */
export interface ProductCreatedV1Payload {
  readonly variantId: string
  readonly templateId: string
  readonly code: string
  readonly type: string
}

/** Ürün şablonu veya varyantı değişti; `changed` değişen alan adları. */
export interface ProductUpdatedV1Payload {
  readonly templateId: string
  readonly variantId: string | null
  readonly changed: readonly string[]
}

export const ProductCreatedV1 = defineEvent<ProductCreatedV1Payload>('product.product-created.v1')
export const ProductUpdatedV1 = defineEvent<ProductUpdatedV1Payload>('product.product-updated.v1')

const text = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || v === '') throw new Error(`${name} boş olmayan metin olmalı`)
  return v
}

export function parseProductCreatedV1(payload: unknown): ProductCreatedV1Payload {
  const v = (payload ?? {}) as Record<string, unknown>
  return {
    variantId: text(v.variantId, 'variantId'),
    templateId: text(v.templateId, 'templateId'),
    code: text(v.code, 'code'),
    type: text(v.type, 'type'),
  }
}

export function parseProductUpdatedV1(payload: unknown): ProductUpdatedV1Payload {
  const v = (payload ?? {}) as Record<string, unknown>
  if (!Array.isArray(v.changed) || v.changed.some((x) => typeof x !== 'string'))
    throw new Error('changed metin dizisi olmalı')
  return {
    templateId: text(v.templateId, 'templateId'),
    variantId: v.variantId === null || v.variantId === undefined ? null : text(v.variantId, 'variantId'),
    changed: [...(v.changed as string[])],
  }
}

/** Fiyat listesi satırı eklendi, değişti ya da kaldırıldı (Mimari Kitapçık örneğindeki olay). */
export interface PriceChangedV1Payload {
  readonly pricelistId: string
  readonly itemId: string
  readonly appliesTo: string
  readonly targetId: string | null
  /** Eski fiyat; yeni satırda null */
  readonly oldPrice: string | null
  /** Yeni fiyat; kaldırılan ve formüllü satırda null */
  readonly newPrice: string | null
  /** Satır formüllüyse formülün kaynağı: başka liste ya da maliyet */
  readonly basis?: 'list' | 'cost'
  readonly validFrom: string
  readonly validTo: string
}

/** Ürün yaşam döngüsü değişti. */
export interface LifecycleChangedV1Payload {
  readonly templateId: string
  readonly from: string
  readonly to: string
}

export const PriceChangedV1 = defineEvent<PriceChangedV1Payload>('product.price-changed.v1')
export const LifecycleChangedV1 = defineEvent<LifecycleChangedV1Payload>('product.lifecycle-changed.v1')

const nullableText = (v: unknown, name: string): string | null => (v === null || v === undefined ? null : text(v, name))
const anyText = (v: unknown, name: string): string => {
  if (typeof v !== 'string') throw new Error(`${name} metin olmalı`)
  return v
}

export function parsePriceChangedV1(payload: unknown): PriceChangedV1Payload {
  const v = (payload ?? {}) as Record<string, unknown>
  return {
    pricelistId: text(v.pricelistId, 'pricelistId'),
    itemId: text(v.itemId, 'itemId'),
    appliesTo: text(v.appliesTo, 'appliesTo'),
    targetId: nullableText(v.targetId, 'targetId'),
    oldPrice: nullableText(v.oldPrice, 'oldPrice'),
    newPrice: nullableText(v.newPrice, 'newPrice'),
    ...(v.basis === 'list' || v.basis === 'cost' ? { basis: v.basis } : {}),
    validFrom: anyText(v.validFrom, 'validFrom'),
    validTo: anyText(v.validTo, 'validTo'),
  }
}

export function parseLifecycleChangedV1(payload: unknown): LifecycleChangedV1Payload {
  const v = (payload ?? {}) as Record<string, unknown>
  return { templateId: text(v.templateId, 'templateId'), from: text(v.from, 'from'), to: text(v.to, 'to') }
}
