/** Çıkış nedenleri (SGK) sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface TerminationCodeDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly isActive: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TerminationCodeInput {
  readonly code: string
  readonly name: string
  readonly isActive?: boolean
}

/** İzin: hr.termination-code.read */
export const ListTerminationCodes = defineQuery<Record<string, never>, TerminationCodeDto[]>('hr.list-termination-codes.v1')
/** İzin: hr.termination-code.read */
export const GetTerminationCode = defineQuery<{ readonly id: string }, TerminationCodeDto>('hr.get-termination-code.v1')
/** İzin: hr.termination-code.create */
export const CreateTerminationCode = defineCommand<TerminationCodeInput, TerminationCodeDto>('hr.create-termination-code.v1')
/** İzin: hr.termination-code.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateTerminationCode = defineCommand<
  TerminationCodeInput & { readonly id: string; readonly version: number },
  TerminationCodeDto
>('hr.update-termination-code.v1')
/** İzin: hr.termination-code.delete */
export const DeleteTerminationCode = defineCommand<{ readonly id: string }, void>('hr.delete-termination-code.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultTerminationCodes: readonly TerminationCodeInput[] = translated([
  { code: '01', name: 'Deneme süreli iş sözleşmesinin işverence feshi', isActive: true },
  { code: '02', name: 'Deneme süreli iş sözleşmesinin işçi tarafından feshi', isActive: true },
  { code: '03', name: 'Belirsiz süreli sözleşmenin işçi tarafından feshi (istifa)', isActive: true },
  { code: '04', name: 'Belirsiz süreli sözleşmenin işveren tarafından haklı sebep bildirilmeden feshi', isActive: true },
  { code: '05', name: 'Belirli süreli iş sözleşmesinin sona ermesi', isActive: true },
  { code: '08', name: 'Emeklilik (yaşlılık) veya toptan ödeme', isActive: true },
  { code: '09', name: 'Malulen emeklilik', isActive: true },
  { code: '10', name: 'Ölüm', isActive: true },
  { code: '11', name: 'İş kazası sonucu ölüm', isActive: true },
  { code: '12', name: 'Askerlik', isActive: true },
  { code: '13', name: 'Kadın işçinin evlenmesi', isActive: true },
  { code: '14', name: 'Emeklilik için yaş dışındaki şartların tamamlanması', isActive: true },
  { code: '15', name: 'Toplu işçi çıkarma', isActive: true },
  { code: '16', name: 'Aynı işverenin başka işyerine nakil', isActive: true },
  { code: '17', name: 'İşyerinin kapanması', isActive: true },
  { code: '18', name: 'İşin sona ermesi', isActive: true },
  { code: '19', name: 'Mevsim bitimi', isActive: true },
  { code: '20', name: 'Kampanya bitimi', isActive: true },
  { code: '21', name: 'Statü değişikliği', isActive: true },
  { code: '22', name: 'Diğer nedenler', isActive: true },
  { code: '23', name: 'İşçi tarafından zorunlu nedenle fesih', isActive: true },
  { code: '24', name: 'İşçi tarafından sağlık nedeniyle fesih', isActive: true },
  { code: '25', name: 'İşçi tarafından, işverenin ahlak ve iyi niyet kurallarına aykırı davranışı nedeniyle fesih', isActive: true },
  { code: '26', name: 'Disiplin kurulu kararı ile fesih', isActive: true },
  { code: '27', name: 'İşveren tarafından zorunlu nedenle veya tutukluluk nedeniyle fesih', isActive: true },
  { code: '28', name: 'İşveren tarafından sağlık nedeniyle fesih', isActive: true },
  { code: '30', name: 'Vize süresinin bitimi', isActive: true },
  { code: '31', name: 'Kanunlar kapsamında, işçinin istek ve kusuru dışında fesih', isActive: true },
  { code: '34', name: 'İşyerinin devri, işin veya işyerinin niteliğinin değişmesi', isActive: true },
  { code: '38', name: 'Doğum nedeniyle işten ayrılma', isActive: true },
  { code: '42', name: 'Gerekli vasıflar hakkında işverenin yanıltılması', isActive: true },
  { code: '43', name: 'İşverene ya da ailesine şeref kırıcı söz veya asılsız ihbar', isActive: true },
  { code: '44', name: 'Başka bir işçiye cinsel taciz', isActive: true },
  { code: '45', name: 'Sataşma, işyerine sarhoş gelme veya madde kullanma', isActive: true },
  { code: '46', name: 'Güveni kötüye kullanma, hırsızlık, sır açıklama', isActive: true },
  { code: '47', name: 'İşyerinde yedi günden fazla hapis gerektiren suç işleme', isActive: true },
  { code: '48', name: 'İzinsiz ya da haklı sebepsiz devamsızlık', isActive: true },
  { code: '49', name: 'Hatırlatıldığı halde görevini yapmamakta ısrar', isActive: true },
  { code: '50', name: 'İşin güvenliğini tehlikeye düşürme ya da işverene zarar verme', isActive: true },
])
/** İzin: hr.termination-code.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultTerminationCodes = defineCommand<Record<string, never>, { readonly added: number }>('hr.load-default-termination-codes.v1')
