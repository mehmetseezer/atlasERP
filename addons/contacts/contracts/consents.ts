/** KVKK aydınlatma ve ticari elektronik ileti izinleri; toplu cari güncelleme (Modül Kitapçığı contacts, v1.1). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type ConsentTypeDto = 'disclosure' | 'marketing_email' | 'marketing_sms' | 'marketing_call'
export type ConsentChannelDto = 'form' | 'web' | 'email' | 'phone' | 'iys' | 'other'

export interface ConsentDto {
  readonly id: string
  /** null ise kayıt carinin kendisi içindir */
  readonly personId: string | null
  readonly personName: string
  readonly type: ConsentTypeDto
  /** Aydınlatmada "bilgilendirildi", iletide "izin verdi"; false ise izin geri alındı */
  readonly granted: boolean
  readonly grantedAt: string
  readonly channel: ConsentChannelDto
  readonly note: string
  readonly documentName: string
  /** Aynı kişi ve türün son kaydı mı */
  readonly current: boolean
}

export interface ConsentInput {
  readonly partnerId: string
  readonly personId?: string
  readonly type: ConsentTypeDto
  readonly granted: boolean
  readonly grantedAt: string
  readonly channel: ConsentChannelDto
  readonly note?: string
  /** Rızanın kanıtı (imzalı form, ekran görüntüsü) */
  readonly document?: { readonly name: string; readonly data: Uint8Array }
}

/** Türün geçerli durumu; kayıt yoksa null */
export type ConsentStateDto = Readonly<Record<ConsentTypeDto, boolean | null>>

/** İzin: contacts.partner.read. En yeni önce. */
export const ListPartnerConsents = defineQuery<{ readonly partnerId: string }, ConsentDto[]>('contacts.list-partner-consents.v1')
/** İzin: contacts.partner.read. Görülebilen etkin carilerin kendi (kişi seçilmemiş) izin durumu. */
export const ListConsentStatus = defineQuery<
  { readonly partnerIds?: readonly string[] },
  Array<{ readonly partnerId: string; readonly code: string; readonly name: string; readonly state: ConsentStateDto }>
>('contacts.list-consent-status.v1')
/** İzin: contacts.partner.read */
export const ReadConsentDocument = defineQuery<
  { readonly id: string },
  { readonly name: string; readonly mime: string; readonly data: Uint8Array }
>('contacts.read-consent-document.v1')
/** İzin: contacts.partner.update. Kayıt değiştirilemez; izin geri alınınca yeni kayıt açılır. */
export const RecordConsent = defineCommand<ConsentInput, { readonly id: string }>('contacts.record-consent.v1')

/** Verilmeyen alan değişmez; null alanı boşaltır. */
export interface PartnerChanges {
  readonly groupId?: string | null
  readonly salesRepUserId?: string | null
  readonly paymentTermCustomerId?: string | null
  readonly paymentTermSupplierId?: string | null
  readonly addSegmentId?: string
  readonly removeSegmentId?: string
}
/** İzin: contacts.partner.update. Toplu güncellemenin tek kayıtlık komutu; öteki alanlara dokunmaz. */
export const PatchPartner = defineCommand<
  { readonly id: string; readonly version: number; readonly changes: PartnerChanges },
  { readonly version: number }
>('contacts.patch-partner.v1')
