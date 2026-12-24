/** Masraf merkezi sözleşmeleri. İzin: accounting.account.read | accounting.account.manage */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type CostCenterTypeDto = 'production' | 'service' | 'admin' | 'sales'
export interface CostCenterInput {
  readonly code: string
  readonly name: string
  readonly type: CostCenterTypeDto
  readonly parentId?: string
  readonly isActive?: boolean
}
export interface CostCenterDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly type: CostCenterTypeDto
  readonly parentId: string | null
  readonly isActive: boolean
  readonly version: number
}

export const ListCostCenters = defineQuery<Record<string, never>, CostCenterDto[]>('accounting.list-cost-centers.v1')
export const CreateCostCenter = defineCommand<CostCenterInput, CostCenterDto>('accounting.create-cost-center.v1')
export const UpdateCostCenter = defineCommand<
  CostCenterInput & { readonly id: string; readonly version: number },
  CostCenterDto
>('accounting.update-cost-center.v1')
/** Fişte kullanılan ya da altı olan merkez silinemez. */
export const DeleteCostCenter = defineCommand<{ readonly id: string }, void>('accounting.delete-cost-center.v1')
