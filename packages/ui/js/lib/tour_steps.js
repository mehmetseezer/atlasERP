/**
 * Tanıtım turunun adımları (ADR-0062). Ortak parçalar her sayfada aynı seçiciyle bulunur, bu yüzden modülün metni
 * olmasa da tur çalışır. Anahtarlar packages/sdk tours.ts içindeki TOUR_PARTS ile aynıdır.
 */
const MAIN = '#main-content'

/** Sayfada anlatılma sırasıyla; `shell` uygulama çerçevesinin parçasıdır. */
export const PARTS = {
  new: { at: `${MAIN} .ax-apane__cmds a.ax-btn--primary[href], ${MAIN} .ax-page-header__actions a.ax-btn--primary[href]`, title: 'Yeni kayıt', text: 'Yeni kayıt formunu bu düğme açar. Kısayolu Alt+N.' },
  steps: { at: `${MAIN} .ax-steps`, title: 'Kaydın durumu', text: 'Kaydın hangi aşamada olduğunu gösterir. Dolu adımlar bitmiştir, vurgulu olan şu anki durumdur.' },
  save: { at: `${MAIN} .ax-apane__icon[type="submit"]`, title: 'Kaydet', text: 'Değişiklikleri kaydeder. Kısayolu Ctrl+S. Kaydedilmemiş değişiklik varken yanında uyarı görünür.' },
  commands: { at: `${MAIN} .ax-apane__cmds`, title: 'İşlemler', text: 'Bu sayfada yapabileceğiniz işlemler burada toplanır. Yetkiniz olmayan işlem görünmez.' },
  period: { at: `${MAIN} .ax-page__period`, title: 'Dönem', text: 'Sayfadaki sayılar ve grafikler seçtiğiniz döneme göre hesaplanır.' },
  tiles: { at: `${MAIN} .ax-tiles`, title: 'Özet kutuları', text: 'Güncel sayıları gösterir. Kutuya tıklayınca o sayının arkasındaki kayıtlar açılır.' },
  chart: { at: `${MAIN} .ax-chart`, title: 'Grafik', text: 'Üstündeki simgelerle grafik türünü değiştirebilir, tabloya çevirebilir ya da tam ekran açabilirsiniz.' },
  board: { at: `${MAIN} [data-tour="board"]`, title: 'Pano', text: 'Her sütun bir durumdur. Yetkiniz varsa kartı başka sütuna sürükleyince kaydın durumu değişir.' },
  calendar: { at: `${MAIN} .ax-month`, title: 'Takvim', text: 'Kayıtlar tarihlerine göre dizilir. Birine tıklayınca kaydın sayfası açılır.' },
  filter: { at: `${MAIN} .ax-qf`, title: 'Hızlı süzgeç', text: 'Alanı seçin, ilk harflerini yazıp Enter’a basın. Arama bütün sayfalarda yapılır. Kısayolu / tuşudur.' },
  views: { at: `${MAIN} .ax-page-header__title-row > .ax-viewsel`, title: 'Görünümler', text: 'Hazır süzgeçler burada. Listeyi süzüp kendi görünümünüzü kaydedebilir, liste hep öyle açılsın diyebilirsiniz.' },
  columns: { at: `${MAIN} .ax-gridopts`, title: 'Sütunlar', text: 'Görmek istemediğiniz sütunları gizleyin, satır yüksekliğini seçin. Tercihiniz hatırlanır.' },
  headers: { at: `${MAIN} .ax-grid__table thead`, title: 'Sütun başlıkları', text: 'Başlığa tıklayınca ekrandaki satırları o sütuna göre sıralar ya da süzersiniz.' },
  bulk: { at: `${MAIN} [data-bulk-all]`, title: 'Toplu işlem', text: 'Satırları işaretleyin; seçilenlerin hepsine birden uygulanabilen düğmeler açılır.' },
  pager: { at: `${MAIN} .ax-pager`, title: 'Sayfalar', text: 'Kayıt sayısı ve sayfa boyutu burada. Liste izin veriyorsa CSV olarak da indirebilirsiniz.' },
  panel: { at: `${MAIN} .ax-factpane`, title: 'Bilgi bölmesi', text: 'Kaydın özeti, geçmişi, yorumları ve ekli dosyaları burada. Sağ üstteki simgeyle daraltabilirsiniz.' },
  menu: { at: '#app-sidebar', shell: true, title: 'Menü', text: 'Açık modülün sayfaları burada. Üstteki düğmeyle menüyü daraltıp yer açabilirsiniz.' },
  modules: { at: '.ax-header [data-modules-trigger]', shell: true, title: 'Modüller', text: 'Yetkiniz olan bütün modülleri açar.' },
  pin: { at: '[data-tour="pin"]', shell: true, title: 'Çalışma sekmesi', text: 'Sık döndüğünüz sayfayı üstte sekme olarak tutar. Kısayolu Alt+T.' },
  notifications: { at: '#ax-notifications-bell', shell: true, title: 'Bildirimler', text: 'Onay istekleri, görevler ve sizi ilgilendiren gelişmeler buraya düşer.' },
  help: { at: '[data-tour="help"]', shell: true, title: 'Turu yeniden açın', text: 'Bulunduğunuz sayfanın tanıtımını istediğiniz zaman bu düğmeyle yeniden başlatabilirsiniz.' },
}

/** Kendiliğinden başlayan tur en çok bu kadar adımdır; kalan parçalar sonraki sayfalarda anlatılır. */
export const AUTO_LIMIT = 7

/**
 * Gösterilecek adımlar: { target, title, text, item }. `item` adım görüldüğünde kaydedilen anahtardır.
 * `manual`: kullanıcı turu kendi açtı; sayfanın bütün adımları gösterilir, modül yalnızca başlangıç sayfasında anlatılır. Kendiliğinden başlayan turda yalnızca
 * görülmemişler kalır. `find(target)` ekrandaki öğeyi döner; olmayan öğenin adımı atlanır.
 */
export function tourSteps(data, { manual, find, heading = '', seen = new Set(data.seen) }) {
  const page = `page:${data.page}`
  const fresh = (item) => manual || !seen.has(item)
  // Sayfa bir kez açıldıysa tur bir daha kendiliğinden başlamaz; anlatılmayan ortak parçalar sonraki yeni sayfaya kalır.
  if (!fresh(page)) return []
  const steps = []
  if (data.module && (manual ? data.root : fresh(`module:${data.module.id}`))) steps.push({ target: '', title: data.module.name, text: data.module.text, item: `module:${data.module.id}` })
  if (manual || data.introduce) steps.push({ target: '', title: data.title || heading || 'Bu sayfa', text: data.text, item: page })
  for (const step of data.steps) if (find(step.target)) steps.push({ ...step, item: page })
  const told = new Set(data.steps.map((s) => s.target))
  for (const [key, { shell, title, text }] of Object.entries(PARTS)) {
    // Çerçeve her sayfada aynıdır: düğmeyle açılan turda yalnızca ana sayfada anlatılır.
    if (told.has(key) || (manual && shell && data.page !== 'home') || !fresh(`part:${key}`) || !find(key)) continue
    // Tek düğmesi "Yeni" olan satır iki kez anlatılmaz.
    if (key === 'commands' && find('new')) continue
    steps.push({ target: key, title, text, item: `part:${key}` })
  }
  return manual ? steps : steps.slice(0, AUTO_LIMIT)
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
