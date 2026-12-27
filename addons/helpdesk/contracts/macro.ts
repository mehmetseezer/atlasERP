/** Yanıt şablonları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Yanıttan sonra durum seçenekleri */
export const MacroNextStatusOptions = translated([
  { value: 'pending_customer', label: 'Müşteri bekleniyor' },
  { value: 'resolved', label: 'Çözüldü' },
] as const)
export type MacroNextStatus = (typeof MacroNextStatusOptions)[number]['value']

export interface MacroDto {
  readonly id: string
  readonly name: string
  readonly body: string
  readonly nextStatus: MacroNextStatus | null
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface MacroInput {
  readonly name: string
  readonly body: string
  readonly nextStatus?: MacroNextStatus
  readonly active?: boolean
}

/** İzin: helpdesk.macro.read */
export const ListMacros = defineQuery<Record<string, never>, MacroDto[]>('helpdesk.list-macros.v1')
/** İzin: helpdesk.macro.read */
export const GetMacro = defineQuery<{ readonly id: string }, MacroDto>('helpdesk.get-macro.v1')
/** İzin: helpdesk.macro.create */
export const CreateMacro = defineCommand<MacroInput, MacroDto>('helpdesk.create-macro.v1')
/** İzin: helpdesk.macro.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateMacro = defineCommand<
  MacroInput & { readonly id: string; readonly version: number },
  MacroDto
>('helpdesk.update-macro.v1')
/** İzin: helpdesk.macro.delete */
export const DeleteMacro = defineCommand<{ readonly id: string }, void>('helpdesk.delete-macro.v1')
