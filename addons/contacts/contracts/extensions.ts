/** Cari kart ekranının genişleme noktası: modül, panel ekleyen modülleri bilmez (Modül Kitapçığı 01, kural 6). */
import { definePanelSlot } from '@atlas/sdk'

/** Cari kartında başka modüllerin paneli (ör. servis kayıtları). */
export const PartnerPanel = definePanelSlot<{ readonly partnerId: string }>('contacts.partner-panel')
