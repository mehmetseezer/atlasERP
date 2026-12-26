/** Zimmet tutanağının anteti ve teslim edenin adı base modülünden okunur. */
import type { QueryBus } from '@atlas/sdk'
import { GetCompany, ListUsers } from '@atlas/addon-base/contracts'
import type { HandoverSource } from '../../application/staff-queries.ts'

export const handoverSource = (queries: () => QueryBus): HandoverSource => ({
  async company() {
    const c = await queries().ask(GetCompany, {})
    const facts = [
      { label: 'Vergi dairesi / no', value: `${c.taxOffice} ${c.taxNumber}`.trim() },
      { label: 'Telefon', value: c.phone },
    ]
    return { name: c.legalName, address: c.address, facts: facts.filter((f) => f.value) }
  },
  async userName(id) {
    return (await queries().ask(ListUsers, {})).find((u) => u.id === id)?.name ?? ''
  },
})
