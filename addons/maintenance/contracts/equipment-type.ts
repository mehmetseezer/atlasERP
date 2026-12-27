/** Ekipman türleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface EquipmentTypeDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface EquipmentTypeInput {
  readonly code: string
  readonly name: string
  readonly active?: boolean
}

/** İzin: maintenance.equipment-type.read */
export const ListEquipmentTypes = defineQuery<Record<string, never>, EquipmentTypeDto[]>('maintenance.list-equipment-types.v1')
/** İzin: maintenance.equipment-type.read */
export const GetEquipmentType = defineQuery<{ readonly id: string }, EquipmentTypeDto>('maintenance.get-equipment-type.v1')
/** İzin: maintenance.equipment-type.create */
export const CreateEquipmentType = defineCommand<EquipmentTypeInput, EquipmentTypeDto>('maintenance.create-equipment-type.v1')
/** İzin: maintenance.equipment-type.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateEquipmentType = defineCommand<
  EquipmentTypeInput & { readonly id: string; readonly version: number },
  EquipmentTypeDto
>('maintenance.update-equipment-type.v1')
/** İzin: maintenance.equipment-type.delete */
export const DeleteEquipmentType = defineCommand<{ readonly id: string }, void>('maintenance.delete-equipment-type.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultEquipmentTypes: readonly EquipmentTypeInput[] = translated([
  { code: 'MAKINE', name: 'Üretim makinesi', active: true },
  { code: 'KALDIRMA', name: 'Kaldırma ve iletme ekipmanı', active: true },
  { code: 'BASINCLI', name: 'Basınçlı kap', active: true },
  { code: 'ELEKTRIK', name: 'Elektrik tesisatı', active: true },
  { code: 'KOMPRESOR', name: 'Kompresör', active: true },
  { code: 'TASIMA', name: 'Taşıma aracı', active: true },
  { code: 'BILGI', name: 'Bilgi işlem ekipmanı', active: true },
])
/** İzin: maintenance.equipment-type.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultEquipmentTypes = defineCommand<Record<string, never>, { readonly added: number }>('maintenance.load-default-equipment-types.v1')
