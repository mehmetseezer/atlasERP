/** Kıymet sınıfları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type CustomFieldDefinition, type CustomFieldValues } from '@atlas/sdk'

/** Amortisman yöntemi seçenekleri */
export const AssetClassDefaultMethodOptions = translated([
  { value: 'straight', label: 'Normal' },
  { value: 'declining', label: 'Azalan bakiyeler' },
] as const)
export type AssetClassDefaultMethod = (typeof AssetClassDefaultMethodOptions)[number]['value']

/** Muhasebe hesap grubu seçenekleri: sınıftaki kıymetlerin Tek Düzen Hesap Planı'ndaki maliyet hesabı (ADR-0034) */
export const AssetAccountGroupOptions = translated([
  { value: 'land', label: 'Arazi ve arsa (250)' },
  { value: 'building', label: 'Bina (252)' },
  { value: 'machinery', label: 'Tesis, makine ve cihaz (253)' },
  { value: 'vehicle', label: 'Taşıt (254)' },
  { value: 'fixture', label: 'Demirbaş (255)' },
  { value: 'other_tangible', label: 'Diğer maddi duran varlık (256)' },
  { value: 'rights', label: 'Haklar (260)' },
  { value: 'leasehold', label: 'Özel maliyet (264)' },
  { value: 'other_intangible', label: 'Diğer maddi olmayan duran varlık (267)' },
] as const)
export type AssetAccountGroup = (typeof AssetAccountGroupOptions)[number]['value']
/** Birikmiş amortismanı 268'de izlenen gruplar; ötekilerinki 257'dedir. */
export const INTANGIBLE_GROUPS: readonly AssetAccountGroup[] = ['rights', 'leasehold', 'other_intangible']

export interface AssetClassDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly defaultLifeMonths: number
  readonly defaultMethod: AssetClassDefaultMethod
  readonly accountRoleSet: AssetAccountGroup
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
  /** Verilmezse "diğer maddi" ya da "diğer maddi olmayan" duran varlık */
  readonly accountRoleSet?: AssetAccountGroup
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
export const DefaultClasses: readonly AssetClassInput[] = translated([
  { code: 'BINA', name: 'İdare ve büro binaları', defaultLifeMonths: 600, defaultMethod: 'straight', accountRoleSet: 'building' },
  { code: 'FABRIKA', name: 'Fabrika ve atölye binaları', defaultLifeMonths: 480, defaultMethod: 'straight', accountRoleSet: 'building' },
  { code: 'MAKINE', name: 'Makine ve cihazlar', defaultLifeMonths: 120, defaultMethod: 'straight', accountRoleSet: 'machinery' },
  { code: 'TASIT', name: 'Otomobiller', defaultLifeMonths: 60, defaultMethod: 'straight', accountRoleSet: 'vehicle' },
  { code: 'KAMYONET', name: 'Hafif kamyon ve kamyonetler', defaultLifeMonths: 48, defaultMethod: 'straight', accountRoleSet: 'vehicle' },
  { code: 'BILGISAYAR', name: 'Bilgisayar ve donanımları', defaultLifeMonths: 48, defaultMethod: 'straight', accountRoleSet: 'fixture' },
  { code: 'MOBILYA', name: 'Büro mobilyası ve demirbaş', defaultLifeMonths: 60, defaultMethod: 'straight', accountRoleSet: 'fixture' },
  { code: 'YAZILIM', name: 'Bilgisayar yazılımları', defaultLifeMonths: 36, defaultMethod: 'straight', accountRoleSet: 'rights', isIntangible: true },
  { code: 'HAKLAR', name: 'Haklar (patent, lisans, telif)', defaultLifeMonths: 180, defaultMethod: 'straight', accountRoleSet: 'rights', isIntangible: true },
])
/** İzin: assets.asset-class.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultClasses = defineCommand<Record<string, never>, { readonly added: number }>('assets.load-default-classes.v1')
/** İzin: assets.asset-class.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetAssetClassCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'assets.get-asset-class-custom-fields.v1'
)
