/** Adaydan gelen kişinin cari kartına eklenmesi ve aktarmada kullanıcı adları (contacts ve base sözleşmeleri). */
import { AuthorizationError, NotFoundError } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import { ListUsers } from '@atlas/addon-base/contracts'
import { GetPartner, SavePartnerPerson } from '@atlas/addon-contacts/contracts'
import type { LinkOption } from '../../application/lead-links.ts'
import type { PartnerPeople } from '../../application/lead-conversion.ts'

const fold = (name: string) => name.toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ').trim()

export const partnerPeople = (queries: () => QueryBus, commands: () => CommandBus): PartnerPeople => ({
  async exists(id) {
    try {
      return (await queries().ask(GetPartner, { id })).isActive
    } catch (error) {
      if (error instanceof NotFoundError) return false
      throw error
    }
  },
  async add(partnerId, person) {
    try {
      const partner = await queries().ask(GetPartner, { id: partnerId })
      if (partner.people.some((p) => fold(p.name) === fold(person.name))) return
      await commands().dispatch(SavePartnerPerson, {
        partnerId,
        name: person.name.slice(0, 120),
        ...(person.email ? { email: person.email } : {}),
        ...(person.phone ? { phone: person.phone.slice(0, 30) } : {}),
        isPrimary: partner.people.length === 0,
      })
    } catch (error) {
      if (!(error instanceof AuthorizationError)) throw error
    }
  },
})

/** Kullanıcı listesini görme izni yoksa boş; aktarmada ad yazılmış satır sorunlu görünür. */
export const userOptions = (queries: () => QueryBus) => async (): Promise<LinkOption[]> => {
  try {
    return (await queries().ask(ListUsers, {})).map((u) => ({ value: u.id, label: u.name }))
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}
