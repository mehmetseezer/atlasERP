/** Satış hedefleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'
import type { TargetLineDto, TargetLineInput } from './target-line.ts'

/** Hedef kime seçenekleri */
export const TargetScopeOptions = translated([
  { value: 'team', label: 'Ekip' },
  { value: 'user', label: 'Kişi' },
] as const)
export type TargetScope = (typeof TargetScopeOptions)[number]['value']

export interface TargetDto {
  readonly id: string
  readonly scope: TargetScope
  readonly teamId: string | null
  readonly userId: string | null
  readonly year: number
  readonly annualRevenue: string | null
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TargetInput {
  readonly scope: TargetScope
  readonly teamId?: string
  readonly userId?: string
  readonly year: number
  readonly annualRevenue?: string
  readonly notes?: string
}

/** Satırlarıyla birlikte kayıt */
export interface TargetDetailDto extends TargetDto {
  readonly lines: readonly TargetLineDto[]
}

/** Belge bütün satırlarıyla kaydedilir: listede olmayan satır silinir. */
export interface TargetDocumentInput extends TargetInput {
  readonly lines: readonly TargetLineInput[]
}

/** İzin: sales.target.read */
export const ListTargets = defineQuery<Record<string, never>, TargetDto[]>('sales.list-targets.v1')
/** İzin: sales.target.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageTargets = defineQuery<{ readonly grid: PageRequest }, PageResult<TargetDto>>('sales.page-targets.v1')
/** İzin: sales.target.read */
export const GetTarget = defineQuery<{ readonly id: string }, TargetDetailDto>('sales.get-target.v1')
/** İzin: sales.target.create */
export const CreateTarget = defineCommand<TargetDocumentInput, TargetDetailDto>('sales.create-target.v1')
/** İzin: sales.target.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateTarget = defineCommand<
  TargetDocumentInput & { readonly id: string; readonly version: number },
  TargetDetailDto
>('sales.update-target.v1')
/** İzin: sales.target.delete */
export const DeleteTarget = defineCommand<{ readonly id: string }, void>('sales.delete-target.v1')
/** İzin: sales.target.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListTargetLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('sales.list-target-link-choices.v1')
