/** Ekipler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery } from '@atlas/sdk'

/** Atama seçenekleri */
export const TeamAssignmentOptions = translated([
  { value: 'manual', label: 'Elle' },
  { value: 'round_robin', label: 'Sırayla' },
  { value: 'least_loaded', label: 'En az yüklü' },
] as const)
export type TeamAssignment = (typeof TeamAssignmentOptions)[number]['value']

export interface TeamDto {
  readonly id: string
  readonly name: string
  readonly leadUserId: string | null
  readonly assignment: TeamAssignment
  readonly workStart: string
  readonly workEnd: string
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TeamInput {
  readonly name: string
  readonly leadUserId?: string
  readonly assignment: TeamAssignment
  readonly workStart: string
  readonly workEnd: string
  readonly active?: boolean
}

/** İzin: helpdesk.team.read */
export const ListTeams = defineQuery<Record<string, never>, TeamDto[]>('helpdesk.list-teams.v1')
/** İzin: helpdesk.team.read */
export const GetTeam = defineQuery<{ readonly id: string }, TeamDto>('helpdesk.get-team.v1')
/** İzin: helpdesk.team.create */
export const CreateTeam = defineCommand<TeamInput, TeamDto>('helpdesk.create-team.v1')
/** İzin: helpdesk.team.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateTeam = defineCommand<
  TeamInput & { readonly id: string; readonly version: number },
  TeamDto
>('helpdesk.update-team.v1')
/** İzin: helpdesk.team.delete */
export const DeleteTeam = defineCommand<{ readonly id: string }, void>('helpdesk.delete-team.v1')
/** İzin: helpdesk.team.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListTeamLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('helpdesk.list-team-link-choices.v1')
/** Ekip ekranında başka modüllerin paneli. */
export const TeamPanel = definePanelSlot<{ readonly teamId: string }>(
  'helpdesk.team-panel'
)
