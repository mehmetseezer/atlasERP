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

/** Risk durumu değişti (eski/yeni durum, gerekçe). */
export interface PartnerRiskChangedV1Payload {
  readonly partnerId: string
  readonly from: string
  readonly to: string
  readonly reason: string
}

/** İki cari birleştirildi: birleşen kart pasife alındı; geçmiş belgeler kendi kimliğini korur. */
export interface PartnersMergedV1Payload {
  readonly keptPartnerId: string
  readonly mergedPartnerId: string
}

/** Gerçek kişi kartı KVKK gereği anonimleştirildi; tutan modüller kendi kopyalarını maskelemelidir. */
export interface PartnerAnonymizedV1Payload {
  readonly partnerId: string
}

export const PartnerCreatedV1 = defineEvent<PartnerCreatedV1Payload>('contacts.partner-created.v1')
export const PartnerUpdatedV1 = defineEvent<PartnerUpdatedV1Payload>('contacts.partner-updated.v1')
export const PartnerRiskChangedV1 = defineEvent<PartnerRiskChangedV1Payload>('contacts.partner-risk-changed.v1')
export const PartnersMergedV1 = defineEvent<PartnersMergedV1Payload>('contacts.partners-merged.v1')
export const PartnerAnonymizedV1 = defineEvent<PartnerAnonymizedV1Payload>('contacts.partner-anonymized.v1')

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

export function parsePartnerRiskChangedV1(payload: unknown): PartnerRiskChangedV1Payload {
  const v = (payload ?? {}) as Record<string, unknown>
  return {
    partnerId: text(v.partnerId, 'partnerId'),
    from: text(v.from, 'from'),
    to: text(v.to, 'to'),
    reason: text(v.reason, 'reason'),
  }
}

export function parsePartnersMergedV1(payload: unknown): PartnersMergedV1Payload {
  const v = (payload ?? {}) as Record<string, unknown>
  return { keptPartnerId: text(v.keptPartnerId, 'keptPartnerId'), mergedPartnerId: text(v.mergedPartnerId, 'mergedPartnerId') }
}

export function parsePartnerAnonymizedV1(payload: unknown): PartnerAnonymizedV1Payload {
  const v = (payload ?? {}) as Record<string, unknown>
  return { partnerId: text(v.partnerId, 'partnerId') }
}
