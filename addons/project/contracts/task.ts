/** Görevler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import {
  defineCommand,
  definePanelSlot,
  defineQuery,
  type CustomFieldDefinition,
  type CustomFieldValues,
  type PageRequest,
  type PageResult,
} from '@atlas/sdk'

/** Öncelik seçenekleri */
export const TaskPriorityOptions = translated([
  { value: 'low', label: 'Düşük' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'Yüksek' },
  { value: 'urgent', label: 'Acil' },
] as const)
export type TaskPriority = (typeof TaskPriorityOptions)[number]['value']

export interface TaskDto {
  readonly id: string
  readonly number: string
  readonly name: string
  readonly projectId: string
  readonly parentId: string | null
  readonly statusId: string | null
  readonly assigneeId: string | null
  readonly priority: TaskPriority
  readonly plannedStart: string | null
  readonly plannedEnd: string | null
  readonly estimateHours: string | null
  readonly billable: boolean
  readonly description: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TaskInput {
  readonly name: string
  readonly projectId: string
  readonly parentId?: string
  readonly statusId?: string
  readonly assigneeId?: string
  readonly priority: TaskPriority
  readonly plannedStart?: string
  readonly plannedEnd?: string
  readonly estimateHours?: string
  /** Verilmezse faturalanabilir */
  readonly billable?: boolean
  readonly description?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: project.task.read */
export const ListTasks = defineQuery<Record<string, never>, TaskDto[]>('project.list-tasks.v1')
/** İzin: project.task.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageTasks = defineQuery<{ readonly grid: PageRequest }, PageResult<TaskDto>>('project.page-tasks.v1')
/** İzin: project.task.read */
export const GetTask = defineQuery<{ readonly id: string }, TaskDto>('project.get-task.v1')
/** İzin: project.task.create */
export const CreateTask = defineCommand<TaskInput, TaskDto>('project.create-task.v1')
/** İzin: project.task.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateTask = defineCommand<
  TaskInput & { readonly id: string; readonly version: number },
  TaskDto
>('project.update-task.v1')
/** İzin: project.task.delete */
export const DeleteTask = defineCommand<{ readonly id: string }, void>('project.delete-task.v1')
/** İzin: project.task.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListTaskLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('project.list-task-link-choices.v1')
/** Görev ekranında başka modüllerin paneli. */
export const TaskPanel = definePanelSlot<{ readonly taskId: string }>(
  'project.task-panel'
)
/** İzin: project.task.update. Panoda sürükleme: kaydı başka bir sütuna (Durum) taşır. */
export const MoveTask = defineCommand<{ readonly id: string; readonly statusId: string }, TaskDto>('project.move-task.v1')
export interface TaskTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: project.task.read. Kaydın geçmişi, en yeni önce. */
export const GetTaskTimeline = defineQuery<{ readonly id: string }, TaskTimelineItem[]>('project.get-task-timeline.v1')
/** İzin: project.task.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetTaskCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'project.get-task-custom-fields.v1'
)
/** İzin: project.task.read. Göreve herkesin yazdığı toplam süre; kayıtların kendisi dönmez. */
export const GetTaskTime = defineQuery<{ readonly taskId: string }, { readonly hours: string }>('project.get-task-time.v1')
