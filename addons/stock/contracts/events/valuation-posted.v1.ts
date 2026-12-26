/**
 * stock.valuation-posted.v1: değerleme kayıtları (iskelet: atlas make:event). accounting bu
 * olayla stok, satılan malın maliyeti, fark ve fire fişlerini keser; stok finansı bilmez.
 */
import { defineEvent } from '@atlas/sdk'
import { arr, decimal, nullable, obj, text } from './parse.ts'

export type AccountRole = 'inventory' | 'cogs' | 'variance' | 'scrap' | 'production'
const ROLES: readonly AccountRole[] = ['inventory', 'cogs', 'variance', 'scrap', 'production']

export interface ValuationPostedV1Payload {
  readonly transferId: string | null
  /** Sayım farkından doğan kayıtlarda sayım */
  readonly countId?: string
  /** Transferin, sayımın ya da hurdaya ayıran belgenin numarası */
  readonly documentNo?: string
  /** Hareketi isteyen belgenin türü (ör. `manufacturing.work-order`, `maintenance.work-order`); elle açılan emirde yoktur */
  readonly sourceType?: string
  /**
   * Maliyet düzeltmesiyse düzeltilen giriş. Bu kayıtlarda miktar sıfırdır; `variance`, stoktan çıkmış malın
   * maliyet artışıdır (artı) ya da azalışıdır (eksi). `landed`: girişe eklenen navlun, gümrük gibi masraf payı.
   */
  readonly adjusts?: 'receipt' | 'production' | 'landed'
  readonly date: string
  readonly currencyCode: string
  readonly entries: ReadonlyArray<{
    readonly valuationId: string
    readonly moveId: string
    readonly variantId: string
    readonly qty: string
    /** Ölçek 2; artı: stok değeri arttı (giriş), eksi: azaldı */
    readonly value: string
    readonly accountRole: AccountRole
  }>
}

export const ValuationPostedV1 = defineEvent<ValuationPostedV1Payload>('stock.valuation-posted.v1')

export function parseValuationPostedV1(payload: unknown): ValuationPostedV1Payload {
  const v = obj(payload)
  const adjusts = v['adjusts']
  if (adjusts !== undefined && adjusts !== 'receipt' && adjusts !== 'production' && adjusts !== 'landed') throw new Error('adjusts geçersiz')
  return {
    transferId: nullable(v, 'transferId'),
    ...(typeof v['countId'] === 'string' ? { countId: v['countId'] } : {}),
    ...(typeof v['documentNo'] === 'string' ? { documentNo: v['documentNo'] } : {}),
    ...(typeof v['sourceType'] === 'string' && v['sourceType'] ? { sourceType: v['sourceType'] } : {}),
    ...(adjusts ? { adjusts } : {}),
    date: text(v, 'date'),
    currencyCode: text(v, 'currencyCode'),
    entries: arr(v, 'entries').map((e) => {
      const accountRole = text(e, 'accountRole') as AccountRole
      if (!ROLES.includes(accountRole)) throw new Error('accountRole geçersiz')
      return {
        valuationId: text(e, 'valuationId'),
        moveId: text(e, 'moveId'),
        variantId: text(e, 'variantId'),
        qty: decimal(e, 'qty'),
        value: decimal(e, 'value'),
        accountRole,
      }
    }),
  }
}
