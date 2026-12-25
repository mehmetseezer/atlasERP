/** Bakım ekipleri sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'
import type { TeamLineDto, TeamLineInput } from './team-line.ts'

export interface TeamDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly managerId: string | null
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TeamInput {
  readonly code: string
  readonly name: string
  readonly managerId?: string
  readonly active?: boolean
}

/** Satırlarıyla birlikte kayıt */
export interface TeamDetailDto extends TeamDto {
  readonly lines: readonly TeamLineDto[]
}

/** Belge bütün satırlarıyla kaydedilir: listede olmayan satır silinir. */
export interface TeamDocumentInput extends TeamInput {
  readonly lines: readonly TeamLineInput[]
}

/** İzin: maintenance.team.read */
export const ListTeams = defineQuery<Record<string, never>, TeamDto[]>('maintenance.list-teams.v1')
/** İzin: maintenance.team.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageTeams = defineQuery<{ readonly grid: PageRequest }, PageResult<TeamDto>>('maintenance.page-teams.v1')
/** İzin: maintenance.team.read */
export const GetTeam = defineQuery<{ readonly id: string }, TeamDetailDto>('maintenance.get-team.v1')
/** İzin: maintenance.team.create */
export const CreateTeam = defineCommand<TeamDocumentInput, TeamDetailDto>('maintenance.create-team.v1')
/** İzin: maintenance.team.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateTeam = defineCommand<
  TeamDocumentInput & { readonly id: string; readonly version: number },
  TeamDetailDto
>('maintenance.update-team.v1')
/** İzin: maintenance.team.delete */
export const DeleteTeam = defineCommand<{ readonly id: string }, void>('maintenance.delete-team.v1')
/** İzin: maintenance.team.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListTeamLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('maintenance.list-team-link-choices.v1')
