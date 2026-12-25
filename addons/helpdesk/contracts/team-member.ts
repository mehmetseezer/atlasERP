/** Ekip üyeleri sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface TeamMemberDto {
  readonly id: string
  readonly teamId: string
  readonly userId: string
  readonly takesTickets: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TeamMemberInput {
  readonly teamId: string
  readonly userId: string
  readonly takesTickets?: boolean
}

/** İzin: helpdesk.team-member.read */
export const ListTeamMembers = defineQuery<Record<string, never>, TeamMemberDto[]>('helpdesk.list-team-members.v1')
/** İzin: helpdesk.team-member.read */
export const GetTeamMember = defineQuery<{ readonly id: string }, TeamMemberDto>('helpdesk.get-team-member.v1')
/** İzin: helpdesk.team-member.create */
export const CreateTeamMember = defineCommand<TeamMemberInput, TeamMemberDto>('helpdesk.create-team-member.v1')
/** İzin: helpdesk.team-member.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateTeamMember = defineCommand<
  TeamMemberInput & { readonly id: string; readonly version: number },
  TeamMemberDto
>('helpdesk.update-team-member.v1')
/** İzin: helpdesk.team-member.delete */
export const DeleteTeamMember = defineCommand<{ readonly id: string }, void>('helpdesk.delete-team-member.v1')
/** İzin: helpdesk.team-member.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListTeamMemberLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('helpdesk.list-team-member-link-choices.v1')
