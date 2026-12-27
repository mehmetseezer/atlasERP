/**
 * Kasanın yazar kasa akışı: cihaz çağrısı ağ üzerindendir, bu yüzden transaction dışında ve iki komutun arasında yapılır.
 * Cihaz hatasında satış tamamlanmaz (iş kuralı 4); fiş basılıp satış yazılamazsa fiş cihazda iptal edilir.
 */
import { ConflictError, DomainError, __ } from '@atlas/kernel'
import { defineQuery, type CommandBus, type QueryBus, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  BeginSale,
  CloseShift,
  CompleteSale,
  EcrError,
  EcrProviders,
  FailSale,
  GetShiftDetail,
  GetVoidRequest,
  SetZReport,
  VoidReceipt,
  type CheckoutInput,
  type CheckoutResult,
  type EcrProvider,
  type ReceiptDto,
  type ShiftDto,
} from '../contracts/index.ts'
import { SELL } from './deps.ts'

interface Bus {
  readonly commands: Pick<CommandBus, 'dispatch'>
  readonly queries: Pick<QueryBus, 'ask'>
}

/** Kurulu ÖKC sağlayıcıları; sağlayıcı nesnesi yalnızca süreç içinde dolaşır. */
export const GetEcrProviders = defineQuery<Record<string, never>, readonly EcrProvider[]>('pos.get-ecr-providers.v1')
export const ecrQueryHandlers = (): Array<QueryHandlerRegistration<Record<string, never>, readonly EcrProvider[]>> => [
  { query: GetEcrProviders, access: SELL, handle: async (_input, ctx) => (await ctx.extensions.collect(EcrProviders, {})).flat() },
]

async function providerOf({ queries }: Bus, code: string): Promise<EcrProvider> {
  const provider = (await queries.ask(GetEcrProviders, {})).find((p) => p.code === code)
  if (!provider) throw new DomainError(__('"{code}" yazar kasa bağlantısının modülü kurulu değil; kasanın yazar kasa ayarını düzeltin.', { code }))
  return provider
}
/** Cihazın kendi hatası kasiyere gösterilir; beklenmeyen hatanın ayrıntısı gösterilmez. */
const reason = (error: unknown) => (error instanceof EcrError ? error.message : __('Yazar kasaya ulaşılamadı.'))

export const checkout = async (bus: Bus, input: CheckoutInput): Promise<ReceiptDto> => finish(bus, await bus.commands.dispatch(BeginSale, input))

/** Fişi cihaza bastırıp satışı tamamlar; cihaz beklemeyen satış zaten tamamdır. */
async function finish(bus: Bus, { receipt, ecr }: CheckoutResult): Promise<ReceiptDto> {
  if (!ecr) return receipt
  const device = { deviceId: ecr.deviceId, model: ecr.model }
  let provider: EcrProvider
  let receiptNo: string
  try {
    provider = await providerOf(bus, ecr.providerCode)
    receiptNo = (await provider.sale(device, ecr.sale)).receiptNo
  } catch (error) {
    const message = error instanceof DomainError ? error.message : reason(error)
    // Cihazın reddettiği satış değiştirilebilir. Yanıt alınamadıysa fiş basılmış olabilir; aynı içerik yeniden sorulur.
    const uncertain = !(error instanceof EcrError || error instanceof DomainError)
    await bus.commands.dispatch(FailSale, { id: receipt.id, message, uncertain })
    throw new ConflictError(__('{message} Satış tamamlanmadı{uncertain}.', { message, uncertain: uncertain ? __('; sepeti değiştirmeden yeniden deneyin') : '' }), { cause: error, details: { uncertain } })
  }
  try {
    return await bus.commands.dispatch(CompleteSale, { id: receipt.id, ecrReceiptNo: receiptNo })
  } catch (error) {
    await provider.void(device, { receiptId: receipt.id, receiptNo })
    await bus.commands.dispatch(FailSale, { id: receipt.id, message: `Satış kaydedilemedi, ${receiptNo} numaralı fiş cihazda iptal edildi.` })
    throw error
  }
}

/** Bağlantı kesikken yapılmış satış. Stok kaydı kurulamıyorsa (ör. seri takibi) çıkış depoya bırakılır, satış kaybolmaz. */
export async function syncSale(bus: Bus, input: CheckoutInput & { readonly offlineAt: string }): Promise<ReceiptDto> {
  const begin = (deferStock: boolean) => bus.commands.dispatch(BeginSale, { ...input, ...(deferStock ? { deferStock } : {}) })
  const result = await begin(false).catch((error: unknown) => {
    if (!(error instanceof ConflictError)) throw error
    return begin(true).catch(() => {
      throw error
    })
  })
  // Bağlantı cihaz fişi basarken kesildiyse satış cihaz yanıtını bekliyordur.
  return finish(bus, result)
}

export async function voidReceipt(bus: Bus, input: { readonly id: string; readonly reason: string }): Promise<ReceiptDto> {
  const { ecr } = await bus.queries.ask(GetVoidRequest, { id: input.id })
  if (ecr)
    try {
      const provider = await providerOf(bus, ecr.providerCode)
      await provider.void({ deviceId: ecr.deviceId, model: ecr.model }, { receiptId: input.id, receiptNo: ecr.receiptNo })
    } catch (error) {
      if (error instanceof DomainError) throw error
      throw new ConflictError(__('{error} Fiş iptal edilmedi.', { error: reason(error) }), { cause: error })
    }
  return bus.commands.dispatch(VoidReceipt, input)
}

export interface CloseInput {
  readonly shiftId: string
  readonly countedCash: string
  readonly zReportNo?: string
  readonly note?: string
  readonly approvalId?: string
}
/**
 * Z raporu günü kapatır; sayım reddedilirse (fark onayı) boşuna alınmasın diye önce vardiya kapanır, sonra cihazdan alınıp
 * numarası yazılır. Alınamazsa vardiya yine kapanır, `warning` döner; numara vardiya kaydından elle girilir.
 */
export async function closeShift(bus: Bus, input: CloseInput): Promise<{ shift: ShiftDto; warning: string }> {
  const { ecr } = await bus.queries.ask(GetShiftDetail, { id: input.shiftId })
  const shift = await bus.commands.dispatch(CloseShift, input)
  if (!ecr || input.zReportNo) return { shift, warning: '' }
  try {
    const provider = await providerOf(bus, ecr.providerCode)
    const { zReportNo } = await provider.zReport({ deviceId: ecr.deviceId, model: ecr.model })
    await bus.commands.dispatch(SetZReport, { shiftId: shift.id, zReportNo })
    return { shift, warning: '' }
  } catch (error) {
    return { shift, warning: __('Z raporu alınamadı: {error} Numarasını vardiya kaydından girin.', { error: error instanceof DomainError ? error.message : reason(error) }) }
  }
}
