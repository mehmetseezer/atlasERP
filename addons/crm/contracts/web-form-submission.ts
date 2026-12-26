/** Web formundan gelen aday. Ziyaretçinin oturumu yoktur: komutu yalnızca dışarıya açık adres çalıştırır (ADR-0042). */
import { defineCommand } from '@atlas/sdk'

export interface WebFormSubmission {
  readonly formId: string
  readonly contactName: string
  readonly companyName?: string
  readonly email: string
  readonly phone?: string
  readonly industry?: string
  readonly companySize?: string
  readonly message?: string
  /** Aydınlatma metnini okudu */
  readonly privacyRead: boolean
  readonly consentMarketing?: boolean
}
/** Yalnızca sistem kimliği. Aday açar; aynı kişinin dakikalar içindeki aynı gönderimi ikinci aday açmaz. */
export const SubmitWebForm = defineCommand<WebFormSubmission, void>('crm.submit-web-form.v1')
