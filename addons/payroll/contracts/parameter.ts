/** Yasal parametreler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Parametre seçenekleri */
export const ParameterNameOptions = translated([
  { value: 'asgari_ucret_brut', label: 'Asgari ücret, aylık brüt (TL)' },
  { value: 'sgk_tavan_katsayi', label: 'SGK tavan katsayısı' },
  { value: 'sgk_isci_orani', label: 'SGK işçi payı (%)' },
  { value: 'sgk_isveren_orani', label: 'SGK işveren payı (%)' },
  { value: 'issizlik_isci', label: 'İşsizlik işçi payı (%)' },
  { value: 'issizlik_isveren', label: 'İşsizlik işveren payı (%)' },
  { value: 'sgdp_isci_orani', label: 'SGDP işçi payı (%)' },
  { value: 'sgdp_isveren_orani', label: 'SGDP işveren payı (%)' },
  { value: 'cirak_matrah_orani', label: 'Çırak ve stajyer: matrahın asgari ücrete oranı (%)' },
  { value: 'cirak_isveren_orani', label: 'Çırak ve stajyer: işveren payı (%)' },
  { value: 'gv_dilimleri', label: 'Gelir vergisi tarifesi (ücret)' },
  { value: 'damga_orani', label: 'Damga vergisi (binde)' },
  { value: 'engellilik_1', label: 'Engellilik indirimi, 1. derece (TL/ay)' },
  { value: 'engellilik_2', label: 'Engellilik indirimi, 2. derece (TL/ay)' },
  { value: 'engellilik_3', label: 'Engellilik indirimi, 3. derece (TL/ay)' },
  { value: 'yemek_istisna_sgk', label: 'Yemek istisnası, SGK (TL/gün)' },
  { value: 'yemek_istisna_gv', label: 'Yemek istisnası, gelir vergisi (TL/gün)' },
  { value: 'sigorta_indirim_orani', label: 'Şahıs sigortası indirimi üst sınırı (ücretin %\'si)' },
  { value: 'fazla_mesai_orani', label: 'Fazla mesai ücreti (saat ücretinin %\'si)' },
  { value: 'fazla_sure_orani', label: 'Fazla süreli çalışma ücreti (saat ücretinin %\'si)' },
  { value: 'icra_azami_oran', label: 'İcra kesintisi üst sınırı (net ücretin %\'si)' },
  { value: 'kidem_tavani', label: 'Kıdem tazminatı tavanı (TL/yıl)' },
  { value: 'ihbar_sureleri', label: 'İhbar süreleri' },
] as const)
export type ParameterName = (typeof ParameterNameOptions)[number]['value']

export interface ParameterDto {
  readonly id: string
  readonly name: ParameterName
  readonly validFrom: string
  readonly validTo: string | null
  readonly value: string
  readonly source: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ParameterInput {
  readonly name: ParameterName
  readonly validFrom: string
  readonly validTo?: string
  readonly value: string
  readonly source?: string
}

/** İzin: payroll.parameter.read */
export const ListParameters = defineQuery<Record<string, never>, ParameterDto[]>('payroll.list-parameters.v1')
/** İzin: payroll.parameter.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageParameters = defineQuery<{ readonly grid: PageRequest }, PageResult<ParameterDto>>('payroll.page-parameters.v1')
/** İzin: payroll.parameter.read */
export const GetParameter = defineQuery<{ readonly id: string }, ParameterDto>('payroll.get-parameter.v1')
/** İzin: payroll.parameter.create */
export const CreateParameter = defineCommand<ParameterInput, ParameterDto>('payroll.create-parameter.v1')
/** İzin: payroll.parameter.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateParameter = defineCommand<
  ParameterInput & { readonly id: string; readonly version: number },
  ParameterDto
>('payroll.update-parameter.v1')
/** İzin: payroll.parameter.delete */
export const DeleteParameter = defineCommand<{ readonly id: string }, void>('payroll.delete-parameter.v1')
export interface ParameterTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: payroll.parameter.read. Kaydın geçmişi, en yeni önce. */
export const GetParameterTimeline = defineQuery<{ readonly id: string }, ParameterTimelineItem[]>('payroll.get-parameter-timeline.v1')
