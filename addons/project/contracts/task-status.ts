/** Görev durumları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface TaskStatusDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly sequence: number
  readonly isDone: boolean
  readonly projectId: string | null
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TaskStatusInput {
  readonly code: string
  readonly name: string
  readonly sequence: number
  readonly isDone?: boolean
  readonly projectId?: string
}

/** İzin: project.task-status.read */
export const ListTaskStatuses = defineQuery<Record<string, never>, TaskStatusDto[]>('project.list-task-statuses.v1')
/** İzin: project.task-status.read */
export const GetTaskStatus = defineQuery<{ readonly id: string }, TaskStatusDto>('project.get-task-status.v1')
/** İzin: project.task-status.create */
export const CreateTaskStatus = defineCommand<TaskStatusInput, TaskStatusDto>('project.create-task-status.v1')
/** İzin: project.task-status.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateTaskStatus = defineCommand<
  TaskStatusInput & { readonly id: string; readonly version: number },
  TaskStatusDto
>('project.update-task-status.v1')
/** İzin: project.task-status.delete */
export const DeleteTaskStatus = defineCommand<{ readonly id: string }, void>('project.delete-task-status.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultTaskStatuses: readonly TaskStatusInput[] = translated([
  { code: 'YAPILACAK', name: 'Yapılacak', sequence: 10 },
  { code: 'SURUYOR', name: 'Sürüyor', sequence: 20 },
  { code: 'KONTROL', name: 'Kontrolde', sequence: 30 },
  { code: 'BITTI', name: 'Tamamlandı', sequence: 40, isDone: true },
])
/** İzin: project.task-status.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultTaskStatuses = defineCommand<Record<string, never>, { readonly added: number }>('project.load-default-task-statuses.v1')
