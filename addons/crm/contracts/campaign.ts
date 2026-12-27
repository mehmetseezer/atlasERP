/** Kampanyalar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type CustomFieldDefinition, type CustomFieldValues, type StateTone } from '@atlas/sdk'

/** Kanal seçenekleri */
export const CampaignChannelOptions = translated([
  { value: 'email', label: 'E-posta' },
  { value: 'fair', label: 'Fuar' },
  { value: 'ads', label: 'Reklam' },
  { value: 'phone', label: 'Telefon' },
] as const)
export type CampaignChannel = (typeof CampaignChannelOptions)[number]['value']

export interface CampaignDto {
  readonly id: string
  readonly name: string
  readonly channel: CampaignChannel
  readonly startsOn: string | null
  readonly endsOn: string | null
  readonly budget: string | null
  readonly status: CampaignStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface CampaignInput {
  readonly name: string
  readonly channel: CampaignChannel
  readonly startsOn?: string
  readonly endsOn?: string
  readonly budget?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: crm.campaign.read */
export const ListCampaigns = defineQuery<Record<string, never>, CampaignDto[]>('crm.list-campaigns.v1')
/** İzin: crm.campaign.read */
export const GetCampaign = defineQuery<{ readonly id: string }, CampaignDto>('crm.get-campaign.v1')
/** İzin: crm.campaign.create */
export const CreateCampaign = defineCommand<CampaignInput, CampaignDto>('crm.create-campaign.v1')
/** İzin: crm.campaign.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateCampaign = defineCommand<
  CampaignInput & { readonly id: string; readonly version: number },
  CampaignDto
>('crm.update-campaign.v1')
/** İzin: crm.campaign.delete */
export const DeleteCampaign = defineCommand<{ readonly id: string }, void>('crm.delete-campaign.v1')

export type CampaignStatus = 'planned' | 'active' | 'done'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const CampaignMachine = translated({
  initial: 'planned',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['planned', 'active'],
  states: [
    { id: 'planned', label: 'Planlandı' },
    { id: 'active', label: 'Yayında', tone: 'info' },
    { id: 'done', label: 'Bitti', tone: 'success' },
  ],
  transitions: [
    { id: 'start', label: 'Başlat', from: ['planned'], to: 'active', group: 'Süreç' },
    { id: 'finish', label: 'Bitir', from: ['active'], to: 'done', group: 'Süreç' },
  ],
} as const satisfies {
  initial: CampaignStatus
  editable: readonly CampaignStatus[]
  states: ReadonlyArray<{ id: CampaignStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly CampaignStatus[]; to: CampaignStatus; group: string }>
})

/** İzin: crm.campaign.start. Başlat: planned → active */
export const StartCampaign = defineCommand<{ readonly id: string; readonly version: number }, CampaignDto>(
  'crm.start-campaign.v1'
)

/** İzin: crm.campaign.finish. Bitir: active → done */
export const FinishCampaign = defineCommand<{ readonly id: string; readonly version: number }, CampaignDto>(
  'crm.finish-campaign.v1'
)
/** İzin: crm.campaign.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetCampaignCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'crm.get-campaign-custom-fields.v1'
)
