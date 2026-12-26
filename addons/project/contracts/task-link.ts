/** Görev bağımlılıkları sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface TaskLinkDto {
  readonly id: string
  readonly fromTaskId: string
  readonly toTaskId: string
  readonly lagDays: number
  readonly projectId: string | null
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TaskLinkInput {
  readonly fromTaskId: string
  readonly toTaskId: string
  readonly lagDays: number
}

/** İzin: project.task-link.read */
export const ListTaskLinks = defineQuery<Record<string, never>, TaskLinkDto[]>('project.list-task-links.v1')
/** İzin: project.task-link.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageTaskLinks = defineQuery<{ readonly grid: PageRequest }, PageResult<TaskLinkDto>>('project.page-task-links.v1')
/** İzin: project.task-link.read */
export const GetTaskLink = defineQuery<{ readonly id: string }, TaskLinkDto>('project.get-task-link.v1')
/** İzin: project.task-link.create */
export const CreateTaskLink = defineCommand<TaskLinkInput, TaskLinkDto>('project.create-task-link.v1')
/** İzin: project.task-link.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateTaskLink = defineCommand<
  TaskLinkInput & { readonly id: string; readonly version: number },
  TaskLinkDto
>('project.update-task-link.v1')
/** İzin: project.task-link.delete */
export const DeleteTaskLink = defineCommand<{ readonly id: string }, void>('project.delete-task-link.v1')
