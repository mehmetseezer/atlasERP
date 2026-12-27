/** Hasar ve cezalar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Tür seçenekleri */
export const IncidentTypeOptions = translated([
  { value: 'accident', label: 'Kaza' },
  { value: 'damage', label: 'Hasar' },
  { value: 'fine', label: 'Trafik cezası' },
] as const)
export type IncidentType = (typeof IncidentTypeOptions)[number]['value']

export interface IncidentDto {
  readonly id: string
  readonly number: string
  readonly vehicleId: string
  readonly type: IncidentType
  readonly occurredOn: string
  readonly driverId: string | null
  readonly driverUserId: string | null
  readonly amount: string | null
  readonly referenceNo: string
  readonly dueOn: string | null
  readonly chargedToDriver: boolean
  readonly location: string
  readonly description: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface IncidentInput {
  readonly vehicleId: string
  readonly type: IncidentType
  readonly occurredOn: string
  readonly driverId?: string
  readonly amount?: string
  readonly referenceNo?: string
  readonly dueOn?: string
  readonly chargedToDriver?: boolean
  readonly location?: string
  readonly description?: string
}

/** İzin: fleet.incident.read */
export const ListIncidents = defineQuery<Record<string, never>, IncidentDto[]>('fleet.list-incidents.v1')
/** İzin: fleet.incident.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageIncidents = defineQuery<{ readonly grid: PageRequest }, PageResult<IncidentDto>>('fleet.page-incidents.v1')
/** İzin: fleet.incident.read */
export const GetIncident = defineQuery<{ readonly id: string }, IncidentDto>('fleet.get-incident.v1')
/** İzin: fleet.incident.create */
export const CreateIncident = defineCommand<IncidentInput, IncidentDto>('fleet.create-incident.v1')
/** İzin: fleet.incident.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateIncident = defineCommand<
  IncidentInput & { readonly id: string; readonly version: number },
  IncidentDto
>('fleet.update-incident.v1')
/** İzin: fleet.incident.delete */
export const DeleteIncident = defineCommand<{ readonly id: string }, void>('fleet.delete-incident.v1')
/** İzin: fleet.incident.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListIncidentLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('fleet.list-incident-link-choices.v1')
export interface IncidentTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: fleet.incident.read. Kaydın geçmişi, en yeni önce. */
export const GetIncidentTimeline = defineQuery<{ readonly id: string }, IncidentTimelineItem[]>('fleet.get-incident-timeline.v1')
