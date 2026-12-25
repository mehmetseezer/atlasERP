/** Kıymet sınıfları sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type CustomFieldDefinition, type CustomFieldValues } from '@atlas/sdk'

/** Amortisman yöntemi seçenekleri */
export const AssetClassDefaultMethodOptions = [
  { value: 'straight', label: 'Normal' },
  { value: 'declining', label: 'Azalan bakiyeler' },
] as const
export type AssetClassDefaultMethod = (typeof AssetClassDefaultMethodOptions)[number]['value']

export interface AssetClassDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly defaultLifeMonths: number
  readonly defaultMethod: AssetClassDefaultMethod
  readonly accountRoleSet: string
  readonly isIntangible: boolean
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface AssetClassInput {
  readonly code: string
  readonly name: string
  readonly defaultLifeMonths: number
  readonly defaultMethod: AssetClassDefaultMethod
  readonly accountRoleSet?: string
  readonly isIntangible?: boolean
  readonly notes?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: assets.asset-class.read */
export const ListClasses = defineQuery<Record<string, never>, AssetClassDto[]>('assets.list-classes.v1')
/** İzin: assets.asset-class.read */
export const GetAssetClass = defineQuery<{ readonly id: string }, AssetClassDto>('assets.get-asset-class.v1')
/** İzin: assets.asset-class.create */
export const CreateAssetClass = defineCommand<AssetClassInput, AssetClassDto>('assets.create-asset-class.v1')
/** İzin: assets.asset-class.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateAssetClass = defineCommand<
  AssetClassInput & { readonly id: string; readonly version: number },
  AssetClassDto
>('assets.update-asset-class.v1')
/** İzin: assets.asset-class.delete */
export const DeleteAssetClass = defineCommand<{ readonly id: string }, void>('assets.delete-asset-class.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultClasses: readonly AssetClassInput[] = [
  { code: 'BINA', name: 'İdare ve büro binaları', defaultLifeMonths: 600, defaultMethod: 'straight' },
  { code: 'FABRIKA', name: 'Fabrika ve atölye binaları', defaultLifeMonths: 480, defaultMethod: 'straight' },
  { code: 'MAKINE', name: 'Makine ve cihazlar', defaultLifeMonths: 120, defaultMethod: 'straight' },
  { code: 'TASIT', name: 'Otomobiller', defaultLifeMonths: 60, defaultMethod: 'straight' },
  { code: 'KAMYONET', name: 'Hafif kamyon ve kamyonetler', defaultLifeMonths: 48, defaultMethod: 'straight' },
  { code: 'BILGISAYAR', name: 'Bilgisayar ve donanımları', defaultLifeMonths: 48, defaultMethod: 'straight' },
  { code: 'MOBILYA', name: 'Büro mobilyası ve demirbaş', defaultLifeMonths: 60, defaultMethod: 'straight' },
  { code: 'YAZILIM', name: 'Bilgisayar yazılımları', defaultLifeMonths: 36, defaultMethod: 'straight', isIntangible: true },
  { code: 'HAKLAR', name: 'Haklar (patent, lisans, telif)', defaultLifeMonths: 180, defaultMethod: 'straight', isIntangible: true },
]
/** İzin: assets.asset-class.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultClasses = defineCommand<Record<string, never>, { readonly added: number }>('assets.load-default-classes.v1')
/** İzin: assets.asset-class.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetAssetClassCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'assets.get-asset-class-custom-fields.v1'
)
