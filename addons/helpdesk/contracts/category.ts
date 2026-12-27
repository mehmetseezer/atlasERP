/** Kategoriler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Varsayılan öncelik seçenekleri */
export const CategoryDefaultPriorityOptions = translated([
  { value: 'low', label: 'Düşük' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'Yüksek' },
  { value: 'urgent', label: 'Acil' },
] as const)
export type CategoryDefaultPriority = (typeof CategoryDefaultPriorityOptions)[number]['value']

export interface CategoryDto {
  readonly id: string
  readonly name: string
  readonly parentId: string | null
  readonly defaultTeamId: string | null
  readonly defaultPriority: CategoryDefaultPriority | null
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface CategoryInput {
  readonly name: string
  readonly parentId?: string
  readonly defaultTeamId?: string
  readonly defaultPriority?: CategoryDefaultPriority
  readonly active?: boolean
}

/** İzin: helpdesk.category.read */
export const ListCategories = defineQuery<Record<string, never>, CategoryDto[]>('helpdesk.list-categories.v1')
/** İzin: helpdesk.category.read */
export const GetCategory = defineQuery<{ readonly id: string }, CategoryDto>('helpdesk.get-category.v1')
/** İzin: helpdesk.category.create */
export const CreateCategory = defineCommand<CategoryInput, CategoryDto>('helpdesk.create-category.v1')
/** İzin: helpdesk.category.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateCategory = defineCommand<
  CategoryInput & { readonly id: string; readonly version: number },
  CategoryDto
>('helpdesk.update-category.v1')
/** İzin: helpdesk.category.delete */
export const DeleteCategory = defineCommand<{ readonly id: string }, void>('helpdesk.delete-category.v1')
