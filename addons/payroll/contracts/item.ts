/** Ödeme ve kesinti türleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Tür seçenekleri */
export const ItemKindOptions = translated([
  { value: 'earning', label: 'Kazanç' },
  { value: 'deduction', label: 'Kesinti' },
] as const)
export type ItemKind = (typeof ItemKindOptions)[number]['value']

/** Vergi matrahından indirim seçenekleri */
export const ItemTaxReliefOptions = translated([
  { value: 'union', label: 'Sendika aidatı (tamamı)' },
  { value: 'insurance', label: 'Şahıs sigortası (sınırlı)' },
] as const)
export type ItemTaxRelief = (typeof ItemTaxReliefOptions)[number]['value']

/** Muhasebe karşılığı seçenekleri */
export const ItemAccountRoleOptions = translated([
  { value: 'union', label: 'Sendika aidatı' },
  { value: 'insurance', label: 'Sigorta primi' },
  { value: 'receivable', label: 'Personelden alacak' },
  { value: 'other', label: 'Diğer kesinti' },
] as const)
export type ItemAccountRole = (typeof ItemAccountRoleOptions)[number]['value']

export interface ItemDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly kind: ItemKind
  readonly sgkSubject: boolean
  readonly gvSubject: boolean
  readonly dvSubject: boolean
  readonly isMeal: boolean
  readonly taxRelief: ItemTaxRelief | null
  readonly accountRole: ItemAccountRole | null
  readonly isActive: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ItemInput {
  readonly code: string
  readonly name: string
  readonly kind: ItemKind
  readonly sgkSubject?: boolean
  readonly gvSubject?: boolean
  readonly dvSubject?: boolean
  readonly isMeal?: boolean
  readonly taxRelief?: ItemTaxRelief
  readonly accountRole?: ItemAccountRole
  readonly isActive?: boolean
}

/** İzin: payroll.item.read */
export const ListItems = defineQuery<Record<string, never>, ItemDto[]>('payroll.list-items.v1')
/** İzin: payroll.item.read */
export const GetItem = defineQuery<{ readonly id: string }, ItemDto>('payroll.get-item.v1')
/** İzin: payroll.item.create */
export const CreateItem = defineCommand<ItemInput, ItemDto>('payroll.create-item.v1')
/** İzin: payroll.item.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateItem = defineCommand<
  ItemInput & { readonly id: string; readonly version: number },
  ItemDto
>('payroll.update-item.v1')
/** İzin: payroll.item.delete */
export const DeleteItem = defineCommand<{ readonly id: string }, void>('payroll.delete-item.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultItems: readonly ItemInput[] = translated([
  { code: 'PRIM', name: 'Prim', kind: 'earning', sgkSubject: true, gvSubject: true, dvSubject: true, isActive: true },
  { code: 'IKRAMIYE', name: 'İkramiye', kind: 'earning', sgkSubject: true, gvSubject: true, dvSubject: true, isActive: true },
  { code: 'YOL', name: 'Yol yardımı (nakit)', kind: 'earning', sgkSubject: true, gvSubject: true, dvSubject: true, isActive: true },
  { code: 'YEMEK', name: 'Yemek yardımı (nakit)', kind: 'earning', sgkSubject: true, gvSubject: true, dvSubject: true, isMeal: true, isActive: true },
  { code: 'SENDIKA', name: 'Sendika aidatı', kind: 'deduction', taxRelief: 'union', accountRole: 'union', isActive: true },
  { code: 'OZELSAGLIK', name: 'Özel sağlık sigortası', kind: 'deduction', taxRelief: 'insurance', accountRole: 'insurance', isActive: true },
  { code: 'DIGERKES', name: 'Diğer kesinti', kind: 'deduction', accountRole: 'other', isActive: true },
])
/** İzin: payroll.item.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultItems = defineCommand<Record<string, never>, { readonly added: number }>('payroll.load-default-items.v1')
