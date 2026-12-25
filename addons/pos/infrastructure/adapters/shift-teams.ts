/** Vardiyalar: kullanıcının ekipleri (üreten: atlas make:entity). Üyelik satırı silinince ekip kayıtları da görünmez olur. */
import type { ShiftTeams } from '../../application/shift.ts'
import type { PosTables } from '../../application/tables.ts'

export const shiftTeams = (t: Pick<PosTables, 'cashiers' | 'stores'>): ShiftTeams => ({
  async ofUser(userId) {
    const [members, led] = await Promise.all([t.cashiers.find({ user_id: userId }), t.stores.find({ manager_id: userId })])
    return [...new Set([...members.map((m) => m.store_id), ...led.map((x) => x.id)])]
  },
})
