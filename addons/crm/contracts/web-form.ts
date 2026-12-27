/** Web formları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Telefon alanı seçenekleri */
export const WebFormPhoneFieldOptions = translated([
  { value: 'hidden', label: 'Sorma' },
  { value: 'optional', label: 'İsteğe bağlı' },
  { value: 'required', label: 'Zorunlu' },
] as const)
export type WebFormPhoneField = (typeof WebFormPhoneFieldOptions)[number]['value']

export interface WebFormDto {
  readonly id: string
  readonly name: string
  readonly active: boolean
  readonly sourceId: string | null
  readonly campaignId: string | null
  readonly ownerId: string | null
  readonly title: string
  readonly intro: string
  readonly phoneField: WebFormPhoneField
  readonly askIndustry: boolean
  readonly askCompanySize: boolean
  readonly thanks: string
  readonly privacyText: string
  readonly askConsent: boolean
  /** Dışarıya açık adresin anahtarı */
  readonly token: string
  readonly submissionCount: number
  readonly lastSubmissionAt: string | null
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface WebFormInput {
  readonly name: string
  readonly active?: boolean
  readonly sourceId?: string
  readonly campaignId?: string
  readonly ownerId?: string
  readonly title: string
  readonly intro?: string
  readonly phoneField: WebFormPhoneField
  readonly askIndustry?: boolean
  readonly askCompanySize?: boolean
  readonly thanks?: string
  readonly privacyText: string
  readonly askConsent?: boolean
}

/** İzin: crm.web-form.read */
export const ListWebForms = defineQuery<Record<string, never>, WebFormDto[]>('crm.list-web-forms.v1')
/** İzin: crm.web-form.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageWebForms = defineQuery<{ readonly grid: PageRequest }, PageResult<WebFormDto>>('crm.page-web-forms.v1')
/** İzin: crm.web-form.read */
export const GetWebForm = defineQuery<{ readonly id: string }, WebFormDto>('crm.get-web-form.v1')
/** İzin: crm.web-form.create */
export const CreateWebForm = defineCommand<WebFormInput, WebFormDto>('crm.create-web-form.v1')
/** İzin: crm.web-form.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateWebForm = defineCommand<
  WebFormInput & { readonly id: string; readonly version: number },
  WebFormDto
>('crm.update-web-form.v1')
/** İzin: crm.web-form.update. Yeni adres verir; eski adres hemen kapanır. */
export const RenewWebFormLink = defineCommand<{ readonly id: string }, WebFormDto>('crm.renew-web-form-link.v1')
/** İzin: crm.web-form.delete */
export const DeleteWebForm = defineCommand<{ readonly id: string }, void>('crm.delete-web-form.v1')
/** İzin: crm.web-form.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListWebFormLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('crm.list-web-form-link-choices.v1')
