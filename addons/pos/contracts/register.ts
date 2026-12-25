/** Kasalar ve ÖKC sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface RegisterDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly storeId: string
  readonly cashboxId: string
  readonly cardAccountId: string
  readonly ecrProvider: string
  readonly ecrDeviceId: string
  readonly ecrModel: string
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface RegisterInput {
  readonly code: string
  readonly name: string
  readonly storeId: string
  readonly cashboxId: string
  readonly cardAccountId?: string
  readonly ecrProvider?: string
  readonly ecrDeviceId?: string
  readonly ecrModel?: string
  readonly active?: boolean
}

/** İzin: pos.register.read */
export const ListRegisters = defineQuery<Record<string, never>, RegisterDto[]>('pos.list-registers.v1')
/** İzin: pos.register.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageRegisters = defineQuery<{ readonly grid: PageRequest }, PageResult<RegisterDto>>('pos.page-registers.v1')
/** İzin: pos.register.read */
export const GetRegister = defineQuery<{ readonly id: string }, RegisterDto>('pos.get-register.v1')
/** İzin: pos.register.create */
export const CreateRegister = defineCommand<RegisterInput, RegisterDto>('pos.create-register.v1')
/** İzin: pos.register.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateRegister = defineCommand<
  RegisterInput & { readonly id: string; readonly version: number },
  RegisterDto
>('pos.update-register.v1')
/** İzin: pos.register.delete */
export const DeleteRegister = defineCommand<{ readonly id: string }, void>('pos.delete-register.v1')
