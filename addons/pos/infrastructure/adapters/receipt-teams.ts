/** Fişler: kullanıcının ekipleri (üreten: atlas make:entity). Üyelik satırı silinince ekip kayıtları da görünmez olur. */
import type { ReceiptTeams } from '../../application/receipt.ts'
import type { PosTables } from '../../application/tables.ts'

export const receiptTeams = (t: Pick<PosTables, 'cashiers' | 'stores'>): ReceiptTeams => ({
  async ofUser(userId) {
    const [members, led] = await Promise.all([t.cashiers.find({ user_id: userId }), t.stores.find({ manager_id: userId })])
    return [...new Set([...members.map((m) => m.store_id), ...led.map((x) => x.id)])]
  },
})
