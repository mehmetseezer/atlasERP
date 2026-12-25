/**
 * Görevler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/task-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListTaskLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type TaskLinkSource = 'baseUser'
export interface TaskLinks {
  readonly choices: Readonly<Record<TaskLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'project.task.read' } as const

export function taskLinkQueryHandlers(links: TaskLinks) {
  const choices: QueryHandlerRegistration<{ source: TaskLinkSource }, LinkOption[]> = {
    query: ListTaskLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as TaskLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
