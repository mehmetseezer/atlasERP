/** E-posta adresleri sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface MailboxDto {
  readonly id: string
  readonly address: string
  readonly displayName: string
  readonly teamId: string | null
  readonly imapHost: string
  readonly imapPort: number
  readonly imapUser: string
  readonly signature: string
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface MailboxInput {
  readonly address: string
  readonly displayName?: string
  readonly teamId?: string
  readonly imapHost: string
  readonly imapPort: number
  readonly imapUser: string
  readonly signature?: string
  readonly active?: boolean
}

/** İzin: helpdesk.mailbox.read */
export const ListMailboxes = defineQuery<Record<string, never>, MailboxDto[]>('helpdesk.list-mailboxes.v1')
/** İzin: helpdesk.mailbox.read */
export const GetMailbox = defineQuery<{ readonly id: string }, MailboxDto>('helpdesk.get-mailbox.v1')
/** İzin: helpdesk.mailbox.create */
export const CreateMailbox = defineCommand<MailboxInput, MailboxDto>('helpdesk.create-mailbox.v1')
/** İzin: helpdesk.mailbox.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateMailbox = defineCommand<
  MailboxInput & { readonly id: string; readonly version: number },
  MailboxDto
>('helpdesk.update-mailbox.v1')
/** İzin: helpdesk.mailbox.delete */
export const DeleteMailbox = defineCommand<{ readonly id: string }, void>('helpdesk.delete-mailbox.v1')
