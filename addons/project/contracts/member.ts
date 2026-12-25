/** Ekip ve ücretler sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface MemberDto {
  readonly id: string
  readonly projectId: string
  readonly userId: string
  readonly role: string
  readonly billRate: string | null
  readonly costRate: string | null
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface MemberInput {
  readonly projectId: string
  readonly userId: string
  readonly role?: string
  readonly billRate?: string
  readonly costRate?: string
}

/** İzin: project.member.read */
export const ListMembers = defineQuery<Record<string, never>, MemberDto[]>('project.list-members.v1')
/** İzin: project.member.read */
export const GetMember = defineQuery<{ readonly id: string }, MemberDto>('project.get-member.v1')
/** İzin: project.member.create */
export const CreateMember = defineCommand<MemberInput, MemberDto>('project.create-member.v1')
/** İzin: project.member.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateMember = defineCommand<
  MemberInput & { readonly id: string; readonly version: number },
  MemberDto
>('project.update-member.v1')
/** İzin: project.member.delete */
export const DeleteMember = defineCommand<{ readonly id: string }, void>('project.delete-member.v1')
/** İzin: project.member.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListMemberLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('project.list-member-link-choices.v1')
export interface MemberTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: project.member.read. Kaydın geçmişi, en yeni önce. */
export const GetMemberTimeline = defineQuery<{ readonly id: string }, MemberTimelineItem[]>('project.get-member-timeline.v1')
