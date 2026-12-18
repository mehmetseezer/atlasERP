import { defineEvent } from '@atlas/sdk'

/** Yeni cari kartı açıldı (contacts sözleşmeleri). */
export interface PartnerCreatedV1Payload {
  readonly partnerId: string
  readonly code: string
  readonly name: string
  readonly roles: readonly string[]
}

/** Cari kartı değişti; `changed` değişen alan adları (adres, kişi ve banka dahil). */
export interface PartnerUpdatedV1Payload {
  readonly partnerId: string
  readonly changed: readonly string[]
}

export const PartnerCreatedV1 = defineEvent<PartnerCreatedV1Payload>('contacts.partner-created.v1')
export const PartnerUpdatedV1 = defineEvent<PartnerUpdatedV1Payload>('contacts.partner-updated.v1')

const text = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || v === '') throw new Error(`${name} boş olmayan metin olmalı`)
  return v
}
const texts = (v: unknown, name: string): string[] => {
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new Error(`${name} metin dizisi olmalı`)
  return [...(v as string[])]
}

export function parsePartnerCreatedV1(payload: unknown): PartnerCreatedV1Payload {
  const v = (payload ?? {}) as Record<string, unknown>
  return {
    partnerId: text(v.partnerId, 'partnerId'),
    code: text(v.code, 'code'),
    name: text(v.name, 'name'),
    roles: texts(v.roles, 'roles'),
  }
}

export function parsePartnerUpdatedV1(payload: unknown): PartnerUpdatedV1Payload {
  const v = (payload ?? {}) as Record<string, unknown>
  return { partnerId: text(v.partnerId, 'partnerId'), changed: texts(v.changed, 'changed') }
}
