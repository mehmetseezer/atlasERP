/** SLA politikaları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Yalnızca bu öncelik seçenekleri */
export const SlaPolicyPriorityOptions = translated([
  { value: 'low', label: 'Düşük' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'Yüksek' },
  { value: 'urgent', label: 'Acil' },
] as const)
export type SlaPolicyPriority = (typeof SlaPolicyPriorityOptions)[number]['value']

export interface SlaPolicyDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly priority: SlaPolicyPriority | null
  readonly categoryId: string | null
  readonly partnerGroupId: string | null
  readonly firstResponseMinutes: number
  readonly resolutionMinutes: number
  readonly aroundTheClock: boolean
  readonly pauseOnPending: boolean
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface SlaPolicyInput {
  readonly code: string
  readonly name: string
  readonly priority?: SlaPolicyPriority
  readonly categoryId?: string
  readonly partnerGroupId?: string
  readonly firstResponseMinutes: number
  readonly resolutionMinutes: number
  readonly aroundTheClock?: boolean
  readonly pauseOnPending?: boolean
  readonly active?: boolean
}

/** İzin: helpdesk.sla-policy.read */
export const ListSlaPolicies = defineQuery<Record<string, never>, SlaPolicyDto[]>('helpdesk.list-sla-policies.v1')
/** İzin: helpdesk.sla-policy.read */
export const GetSlaPolicy = defineQuery<{ readonly id: string }, SlaPolicyDto>('helpdesk.get-sla-policy.v1')
/** İzin: helpdesk.sla-policy.create */
export const CreateSlaPolicy = defineCommand<SlaPolicyInput, SlaPolicyDto>('helpdesk.create-sla-policy.v1')
/** İzin: helpdesk.sla-policy.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateSlaPolicy = defineCommand<
  SlaPolicyInput & { readonly id: string; readonly version: number },
  SlaPolicyDto
>('helpdesk.update-sla-policy.v1')
/** İzin: helpdesk.sla-policy.delete */
export const DeleteSlaPolicy = defineCommand<{ readonly id: string }, void>('helpdesk.delete-sla-policy.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultSlaPolicies: readonly SlaPolicyInput[] = translated([
  { code: 'STANDART', name: 'Standart', firstResponseMinutes: 240, resolutionMinutes: 1440, pauseOnPending: true, active: true },
  { code: 'TUKETICI', name: 'Tüketici şikâyeti (30 gün)', firstResponseMinutes: 43200, resolutionMinutes: 43200, aroundTheClock: true, active: false },
])
/** İzin: helpdesk.sla-policy.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultSlaPolicies = defineCommand<Record<string, never>, { readonly added: number }>('helpdesk.load-default-sla-policies.v1')
/** İzin: helpdesk.sla-policy.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListSlaPolicyLinkChoices = defineQuery<
  { readonly source: 'contactsPartnerGroup' },
  Array<{ readonly value: string; readonly label: string }>
>('helpdesk.list-sla-policy-link-choices.v1')
