/** Satış ekipleri sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'
import type { TeamLineDto, TeamLineInput } from './team-line.ts'

export interface TeamDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly leaderId: string | null
  readonly active: boolean
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TeamInput {
  readonly code: string
  readonly name: string
  readonly leaderId?: string
  readonly active?: boolean
  readonly notes?: string
}

/** Satırlarıyla birlikte kayıt */
export interface TeamDetailDto extends TeamDto {
  readonly lines: readonly TeamLineDto[]
}

/** Belge bütün satırlarıyla kaydedilir: listede olmayan satır silinir. */
export interface TeamDocumentInput extends TeamInput {
  readonly lines: readonly TeamLineInput[]
}

/** İzin: sales.team.read */
export const ListTeams = defineQuery<Record<string, never>, TeamDto[]>('sales.list-teams.v1')
/** İzin: sales.team.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageTeams = defineQuery<{ readonly grid: PageRequest }, PageResult<TeamDto>>('sales.page-teams.v1')
/** İzin: sales.team.read */
export const GetTeam = defineQuery<{ readonly id: string }, TeamDetailDto>('sales.get-team.v1')
/** İzin: sales.team.create */
export const CreateTeam = defineCommand<TeamDocumentInput, TeamDetailDto>('sales.create-team.v1')
/** İzin: sales.team.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateTeam = defineCommand<
  TeamDocumentInput & { readonly id: string; readonly version: number },
  TeamDetailDto
>('sales.update-team.v1')
/** İzin: sales.team.delete */
export const DeleteTeam = defineCommand<{ readonly id: string }, void>('sales.delete-team.v1')
/** İzin: sales.team.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListTeamLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('sales.list-team-link-choices.v1')
