/** E-posta adresleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { MailboxRefs } from '../../application/mailbox.ts'
import type { HelpdeskTables } from '../../application/tables.ts'

export const mailboxRefs = (t: Pick<HelpdeskTables, 'teams'>): MailboxRefs => ({
  teamId: (id) => t.teams.findOne({ id }),
})
