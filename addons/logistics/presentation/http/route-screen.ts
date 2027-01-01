/** Rotanın ekran değerleri: sefer kaydı ve şoför sayfası aynı listeyi gösterir. */
import { __, dateText } from '@atlas/kernel'
import type { TripRouteDto } from '../../contracts/index.ts'

export const routeScreen = ({ points, mapUrls, embedUrl }: TripRouteDto) => ({
  embed: embedUrl,
  items: points.map((p) => ({
    icon: p.kind === 'load' ? 'ti ti-arrow-up' : 'ti ti-arrow-down',
    title: `${p.kind === 'load' ? __('Yükle') : __('İndir')} · ${p.place}`,
    time: [p.on && dateText(p.on), p.time].filter(Boolean).join(' '),
    text: [p.orderNumber, p.address, p.contact].filter(Boolean).join(' · '),
  })),
  maps: mapUrls.map((href, i) => ({ href, text: mapUrls.length === 1 ? __('Rotayı haritada aç') : __('Rotayı haritada aç ({part}. bölüm)', { part: i + 1 }) })),
})
