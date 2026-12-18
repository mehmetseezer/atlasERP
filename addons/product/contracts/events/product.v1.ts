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
