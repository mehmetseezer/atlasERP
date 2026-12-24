/** Mükerrer aday uyarısı ve var olan cariye bağlama (Modül Kitapçığı crm, iş kuralı 1 ve 3). */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { LeadDto } from './lead.ts'

export interface LeadMatchDto {
  readonly type: 'lead' | 'partner'
  readonly id: string
  /** Numara ya da cari kodu */
  readonly code: string
  readonly name: string
  /** Eşleşen bilgiler: e-posta, telefon, şirket adı */
  readonly reasons: readonly string[]
}
export interface LeadDuplicatesDto {
  readonly matches: readonly LeadMatchDto[]
  /** Kullanıcının göremediği eşleşen aday sayısı; ayrıntısı verilmez */
  readonly hidden: number
}

/** İzin: crm.lead.read. Aynı e-posta, telefon ya da şirket adıyla kayıtlı aday ve cariler. */
export const FindLeadDuplicates = defineQuery<{ readonly id: string }, LeadDuplicatesDto>('crm.find-lead-duplicates.v1')
/** İzin: crm.lead.update. Adayı var olan cariye bağlar; dönüştürmede yeni cari açılmaz. */
export const LinkLeadPartner = defineCommand<{ readonly id: string; readonly partnerId: string }, LeadDto>('crm.link-lead-partner.v1')
