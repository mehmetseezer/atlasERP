/** Mağaza, kasa ve kasiyer kayıtlarının iş kuralları (Modül Kitapçığı pos, iş kuralları 1, 2, 4). */
import { AuthorizationError, ConflictError, ValidationError, __ } from '@atlas/kernel'
import { EcrProviders, FISCAL_EARCHIVE, FISCAL_MANUAL, type CashierInput, type RegisterInput, type StoreInput } from '../contracts/index.ts'
import { CURRENCY } from '../domain/money.ts'
import type { CashierRow } from './cashier.ts'
import type { Choice, PosDeps } from './deps.ts'
import type { RegisterRow } from './register.ts'
import type { RecordRules } from './rules.ts'
import type { StoreRow } from './store.ts'

const invalid = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])

export const storeRules = ({ t, s }: PosDeps): RecordRules<StoreInput, StoreRow> => ({
  async write(input, _ctx, before) {
    if (input.pricelistId !== before?.pricelist_id && (await s.pricelistCurrency(input.pricelistId)) !== CURRENCY) throw invalid('pricelistId', __('mağaza listesi TL olmalı'))
    if (before && (input.active === false || input.warehouseId !== before.warehouse_id || input.customerId !== before.customer_id)) {
      const busy = [...(await t.shifts.find({ store_id: before.id, status: 'open' })), ...(await t.shifts.find({ store_id: before.id, status: 'closing' }))]
      if (busy.length) throw new ConflictError(__('{number} numaralı vardiya kapanmadan mağazanın deposu, carisi ve durumu değiştirilemez.', { number: busy[0]!.number }))
    }
    return {}
  },
})

export const registerRules = ({ t, s }: PosDeps): RecordRules<RegisterInput, RegisterRow> => {
  async function assertAccount(path: string, value: string | undefined, old: string | undefined, load: () => Promise<Choice[]>, message: string) {
    if (!value || value === old) return
    const options = await load().catch((error: unknown) => {
      if (error instanceof AuthorizationError) throw invalid(path, __('finans hesaplarını görme izniniz yok'))
      throw error
    })
    if (!options.some((o) => o.value === value)) throw invalid(path, message)
  }
  return {
    async write(input, ctx, before) {
      await assertAccount('cashboxId', input.cashboxId, before?.cashbox_id, () => s.cashboxes(), __('etkin bir TL kasası seçin'))
      await assertAccount('cardAccountId', input.cardAccountId, before?.card_account_id, () => s.cardAccounts(), __('POS türünde etkin bir TL hesabı seçin'))
      const provider = input.ecrProvider ?? ''
      if (provider !== (before?.ecr_provider ?? '') && provider !== FISCAL_EARCHIVE && provider !== FISCAL_MANUAL) {
        const known = (await ctx.extensions.collect(EcrProviders, {})).flat()
        if (!known.some((p) => p.code === provider)) throw invalid('ecrProvider', __('listeden bir bağlantı seçin'))
      }
      if (provider !== FISCAL_EARCHIVE && provider !== FISCAL_MANUAL && !input.ecrDeviceId) throw invalid('ecrDeviceId', __('bağlı yazar kasada sicil no zorunlu'))
      if (before) {
        const changed = input.storeId !== before.store_id || input.cashboxId !== before.cashbox_id || (input.cardAccountId ?? '') !== before.card_account_id || provider !== before.ecr_provider || (input.ecrDeviceId ?? '') !== before.ecr_device_id || input.active === false
        const busy = changed ? ((await t.shifts.findOne({ register_id: before.id, status: 'open' })) ?? (await t.shifts.findOne({ register_id: before.id, status: 'closing' }))) : undefined
        if (busy) throw new ConflictError(__('{number} numaralı vardiya kapanmadan kasanın hesapları, yazar kasası ve durumu değiştirilemez.', { number: busy.number }))
      }
      return {}
    },
  }
}

export const cashierRules = ({ t, s }: PosDeps): RecordRules<CashierInput, CashierRow> => ({
  async write(input, _ctx, before) {
    const same = await t.cashiers.findOne({ store_id: input.storeId, user_id: input.userId })
    if (same && same.id !== before?.id) throw invalid('userId', __('bu kullanıcı mağazada zaten tanımlı'))
    if (before && before.role === 'manager' && input.role !== 'manager') await t.cashierPins.delete({ id: before.id })
    return {
      ...(before && input.role !== 'manager' ? { has_pin: 0 } : {}),
      user_name: input.userId === before?.user_id ? before.user_name : await s.userName(input.userId),
    }
  },
  async remove(row) {
    if (await t.shifts.count({ store_id: row.store_id, cashier_id: row.user_id, status: 'open' })) throw new ConflictError(__('Kasiyerin açık vardiyası var; önce vardiya kapanmalı.'))
    await t.cashierPins.delete({ id: row.id })
  },
})
