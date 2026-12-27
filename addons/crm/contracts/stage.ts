/** Aşamalar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface StageDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly sequence: number
  readonly probability: number
  readonly requiresRevenue: boolean
  readonly requiresClose: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface StageInput {
  readonly code: string
  readonly name: string
  readonly sequence: number
  readonly probability: number
  readonly requiresRevenue?: boolean
  readonly requiresClose?: boolean
}

/** İzin: crm.stage.read */
export const ListStages = defineQuery<Record<string, never>, StageDto[]>('crm.list-stages.v1')
/** İzin: crm.stage.read */
export const GetStage = defineQuery<{ readonly id: string }, StageDto>('crm.get-stage.v1')
/** İzin: crm.stage.create */
export const CreateStage = defineCommand<StageInput, StageDto>('crm.create-stage.v1')
/** İzin: crm.stage.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateStage = defineCommand<
  StageInput & { readonly id: string; readonly version: number },
  StageDto
>('crm.update-stage.v1')
/** İzin: crm.stage.delete */
export const DeleteStage = defineCommand<{ readonly id: string }, void>('crm.delete-stage.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultStages: readonly StageInput[] = translated([
  { code: '10', name: 'İlk görüşme', sequence: 10, probability: 10 },
  { code: '20', name: 'İhtiyaç analizi', sequence: 20, probability: 30 },
  { code: '30', name: 'Teklif verildi', sequence: 30, probability: 60, requiresRevenue: true, requiresClose: true },
  { code: '40', name: 'Pazarlık', sequence: 40, probability: 80, requiresRevenue: true, requiresClose: true },
])
/** İzin: crm.stage.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultStages = defineCommand<Record<string, never>, { readonly added: number }>('crm.load-default-stages.v1')
