/** Yakıt ve servis ekranındaki satıcı faturası düğmesi. */
import { AuthorizationError } from '@atlas/kernel'
import type { HttpRequestContext } from '@atlas/sdk'
import { CreateFleetBill, type BillableSource } from '../../contracts/index.ts'
import { formFailure, type FormFailure } from './form-errors.ts'

interface Billable {
  readonly id: string
  readonly vendorId: string
  readonly billId: string
}
/** Fatura açılabiliyorsa düğme, açılmışsa bağlantı. Finansta silinen taslağın yerine yenisi de bu düğmeyle açılır. */
export async function billActions(ctx: HttpRequestContext, action: string, record: Billable | undefined) {
  if (!record) return { bill: null }
  const canBill = !!record.vendorId && (await ctx.can('fleet.bill.create'))
  return { bill: { action: canBill ? action : '', open: record.billId ? `/finance/bills/${record.billId}` : '' } }
}

/** Başarılıysa undefined */
export async function createBill(ctx: HttpRequestContext, source: BillableSource, id: string): Promise<FormFailure | undefined> {
  try {
    await ctx.commands.dispatch(CreateFleetBill, { source, id })
    return undefined
  } catch (error) {
    return error instanceof AuthorizationError ? { message: error.message, fields: {} } : formFailure(error)
  }
}
