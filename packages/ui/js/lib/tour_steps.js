/**
 * Tanıtım turunun adımları (ADR-0062). Ortak parçalar her sayfada aynı seçiciyle bulunur, bu yüzden modülün metni
 * olmasa da tur çalışır. Anahtarlar packages/sdk tours.ts içindeki TOUR_PARTS ile aynıdır.
 */
import { __ } from '../lib/i18n.js'
const MAIN = '#main-content'

/** Sayfada anlatılma sırasıyla; `shell` uygulama çerçevesinin parçasıdır. */
export const PARTS = {
  new: { at: `${MAIN} .ax-apane__cmds a.ax-btn--primary[href], ${MAIN} .ax-page-header__actions a.ax-btn--primary[href]`, title: __('Yeni kayıt'), text: __('Yeni kayıt formunu bu düğme açar. Kısayolu Alt+N.') },
  steps: { at: `${MAIN} .ax-steps`, title: __('Kaydın durumu'), text: __('Kaydın hangi aşamada olduğunu gösterir. Dolu adımlar bitmiştir, vurgulu olan şu anki durumdur.') },
  save: { at: `${MAIN} .ax-apane__icon[type="submit"]`, title: __('Kaydet'), text: __('Değişiklikleri kaydeder. Kısayolu Ctrl+S. Kaydedilmemiş değişiklik varken yanında uyarı görünür.') },
  commands: { at: `${MAIN} .ax-apane__cmds`, title: __('İşlemler'), text: __('Bu sayfada yapabileceğiniz işlemler burada toplanır. Yetkiniz olmayan işlem görünmez.') },
  period: { at: `${MAIN} .ax-page__period`, title: __('Dönem'), text: __('Sayfadaki sayılar ve grafikler seçtiğiniz döneme göre hesaplanır.') },
  tiles: { at: `${MAIN} .ax-tiles`, title: __('Özet kutuları'), text: __('Güncel sayıları gösterir. Kutuya tıklayınca o sayının arkasındaki kayıtlar açılır.') },
  chart: { at: `${MAIN} .ax-chart`, title: __('Grafik'), text: __('Üstündeki simgelerle grafik türünü değiştirebilir, tabloya çevirebilir ya da tam ekran açabilirsiniz.') },
  board: { at: `${MAIN} [data-tour="board"]`, title: __('Pano'), text: __('Her sütun bir durumdur. Yetkiniz varsa kartı başka sütuna sürükleyince kaydın durumu değişir.') },
  calendar: { at: `${MAIN} .ax-month`, title: __('Takvim'), text: __('Kayıtlar tarihlerine göre dizilir. Birine tıklayınca kaydın sayfası açılır.') },
  filter: { at: `${MAIN} .ax-qf`, title: __('Hızlı süzgeç'), text: __('Alanı seçin, ilk harflerini yazıp Enter’a basın. Arama bütün sayfalarda yapılır. Kısayolu / tuşudur.') },
  views: { at: `${MAIN} .ax-page-header__title-row > .ax-viewsel`, title: __('Görünümler'), text: __('Hazır süzgeçler burada. Listeyi süzüp kendi görünümünüzü kaydedebilir, liste hep öyle açılsın diyebilirsiniz.') },
  columns: { at: `${MAIN} .ax-gridopts`, title: __('Sütunlar'), text: __('Görmek istemediğiniz sütunları gizleyin, satır yüksekliğini seçin. Tercihiniz hatırlanır.') },
  headers: { at: `${MAIN} .ax-grid__table thead`, title: __('Sütun başlıkları'), text: __('Başlığa tıklayınca ekrandaki satırları o sütuna göre sıralar ya da süzersiniz.') },
  bulk: { at: `${MAIN} [data-bulk-all]`, title: __('Toplu işlem'), text: __('Satırları işaretleyin; seçilenlerin hepsine birden uygulanabilen düğmeler açılır.') },
  pager: { at: `${MAIN} .ax-pager`, title: __('Sayfalar'), text: __('Kayıt sayısı ve sayfa boyutu burada. Liste izin veriyorsa CSV olarak da indirebilirsiniz.') },
  panel: { at: `${MAIN} .ax-factpane`, title: __('Bilgi bölmesi'), text: __('Kaydın özeti, geçmişi, yorumları ve ekli dosyaları burada. Sağ üstteki simgeyle daraltabilirsiniz.') },
  menu: { at: '#app-sidebar', shell: true, title: __('Menü'), text: __('Açık modülün sayfaları burada. Üstteki düğmeyle menüyü daraltıp yer açabilirsiniz.') },
  modules: { at: '.ax-header [data-modules-trigger]', shell: true, title: __('Modüller'), text: __('Yetkiniz olan bütün modülleri açar.') },
  pin: { at: '[data-tour="pin"]', shell: true, title: __('Çalışma sekmesi'), text: __('Sık döndüğünüz sayfayı üstte sekme olarak tutar. Kısayolu Alt+T.') },
  notifications: { at: '#ax-notifications-bell', shell: true, title: __('Bildirimler'), text: __('Onay istekleri, görevler ve sizi ilgilendiren gelişmeler buraya düşer.') },
  help: { at: '[data-tour="help"], [data-tour="help-menu"]', shell: true, title: __('Turu yeniden açın'), text: __('Bulunduğunuz sayfanın tanıtımını istediğiniz zaman bu düğmeyle yeniden başlatabilirsiniz.') },
}

/** Gösterilecek adımlar: { target, title, text }. `find(target)` ekrandaki öğeyi döner; olmayan öğenin adımı atlanır. */
export function tourSteps(data, { find, heading = '' }) {
  const steps = []
  if (data.module) steps.push({ target: '', title: data.module.name, text: data.module.text })
  steps.push({ target: '', title: data.title || heading || __('Bu sayfa'), text: data.text })
  steps.push(...data.steps.filter((step) => find(step.target)))
  const told = new Set(data.steps.map((s) => s.target))
  for (const [key, { shell, title, text }] of Object.entries(PARTS)) {
    // Çerçeve her sayfada aynıdır, yalnızca ana sayfada anlatılır.
    if (told.has(key) || (shell && data.page !== 'home') || !find(key)) continue
    // Tek düğmesi "Yeni" olan satır iki kez anlatılmaz.
    if (key === 'commands' && find('new')) continue
    steps.push({ target: key, title, text })
  }
  return steps
}

const GAP = 14
const MARGIN = 12

/** Kartın yeri: önce altı, sonra üstü, sağı, solu; hiçbirine sığmazsa (ya da hedef yoksa) ortası. */
export function placeCard(rect, card, viewport) {
  const clamp = (value, max) => Math.max(MARGIN, Math.min(value, max - MARGIN))
  const left = (x) => clamp(x, viewport.width - card.width)
  const top = (y) => clamp(y, viewport.height - card.height)
  if (rect) {
    const x = left(rect.left + rect.width / 2 - card.width / 2)
    const y = top(rect.top + rect.height / 2 - card.height / 2)
    if (rect.bottom + GAP + card.height + MARGIN <= viewport.height) return { side: 'below', left: x, top: rect.bottom + GAP }
    if (rect.top - GAP - card.height >= MARGIN) return { side: 'above', left: x, top: rect.top - GAP - card.height }
    if (rect.right + GAP + card.width + MARGIN <= viewport.width) return { side: 'right', left: rect.right + GAP, top: y }
    if (rect.left - GAP - card.width >= MARGIN) return { side: 'left', left: rect.left - GAP - card.width, top: y }
  }
  return { side: 'center', left: left((viewport.width - card.width) / 2), top: top((viewport.height - card.height) / 2) }
}
