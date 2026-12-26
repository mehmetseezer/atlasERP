# @atlas/ui

Atlas ERP'nin hazır Edge partial kütüphanesi ve **component registry**'si
(Mimari Kitapçığı v2.1, Bölüm 14 — Edge.js + Tailwind v4 + Turbo + Alpine.js + SortableJS).
Bileşenler eski sistemin `resources/` klasöründen birebir taşındı; yalnızca disk
referansları `atlas::` → `ui::` olarak değiştirildi.

```
packages/ui/
├── registry.json        # blok tipi → Edge partial, ikon, kategori, prop şeması (Bölüm 14.4)
├── views/
│   ├── components/      # 37 Fluent 2 bileşeni + 14 form ilkeli (field/, input/, …)
│   ├── partials/        # uygulama kabuğu: topbar, sidebar, workspace tabs, toast, onay, …
│   └── kitchen_sink/    # registry'deki her kaydı render eden sayfa
├── css/
│   ├── app.css          # Fluent 2 token'ları + Tailwind v4 giriş dosyası
│   └── components/boards.css  # kanban/gantt stilleri (eskiden CRM addon'undaydı)
├── js/                  # tarayıcı girişi: index.js
│   ├── lib/             # csrf, kullanıcı/şirket kapsamlı localStorage, menü meta
│   ├── behaviors/       # window.AtlasIcon, CSV dışa aktarım, kanban DnD
│   ├── stores/          # Alpine store'ları: ui, toasts, loading
│   ├── components/      # Alpine.data: fluentDataGrid, topbarSearch, kanbanBoard, ganttTimeline
│   ├── lifecycle/       # Turbo kancaları, çift gönderim koruması
│   └── modules/         # confirm_dialog, record_form, workspace_tabs
├── server/              # mountUi(edge): `ui` diskini bağlar + görünüm yardımcıları
└── kitchen-sink/        # bağımsız render betiği, örnek veri, Vite yapılandırması
```

## Host uygulamada kullanım

```js
import edge from 'edge.js'
import { mountUi } from '@atlas/ui/server'

mountUi(edge) // ui diski + resolveIcon, paginationUrl, paginationPages, exportUrl
```

```edge
@!component('ui::components/button', { text: 'Kaydet', icon: 'ti ti-device-floppy' })
```

Vite giriş noktaları: `packages/ui/css/app.css` ve `packages/ui/js/index.js`.
Uygulama kabuğu (`ui::components/layout`) host'tan menü/oturum verisi bekler; liste
`registry.json → components.layout.requiresContext` içinde.

## Sayfa şablonları (D365 düzeni)

Modül ekranları aşağıdaki kalıplardan birine uyar. Liste ve kayıt ekranlarında hızlı arama ve hızlı filtre
çubuğu kullanılmaz; liste filtrelemesi tablo kolon başlıklarındaki menüden yapılır.

**Çalışma alanı:** `workspace` bileşeni sayfanın tamamını kurar: ad, süzgeç ve komutlar tek satırda; altında özet
kutucukları (en çok 6), sekmeli listeler ve göstergeler, sağda ilgili bağlantılar. Verisi `@atlas/sdk` içindeki
`workspaceList` ve `workspacePeriod` ile hazırlanır. Kutucuğun `href`i `#liste` ise o sekme açılır. Örnek: `addons/purchase`.

**Liste sayfası:** `action_pane` (işlem çubuğu) → `page_header` (başlık, kayıt sayısı) → `list_factbox`
içinde `data_table`. `list_factbox` seçili satırın bilgilerini sağdaki bilgi bölmesinde gösterir (D365 liste
FactBox'ı): ilk satır seçili açılır, tıklama ve ok tuşlarıyla seçim değişir, Enter kaydı açar. Satır
`data-fact` taşımıyorsa sütun başlıkları ve hücre metinleri kullanılır. Hızlı arama ve hızlı filtre
kullanılmaz.

**Kayıt sayfası (D365 F&O "Details" düzeni):**

1. `action_pane`: tek satır. Geri, ince çizgiyle ayrılan komut grupları, sağda Paylaş ve Yenile (bileşen
   kendisi ekler). Grup adı (`caption`) yalnızca ekran okuyucuya söylenir. Birden çok sekme varsa altta ikinci
   satırdadır; tek sekme çizilmez. Sayfada `page_header` ya da `record_header` yoksa ad `title` ile verilir.
   Yalnızca sayfanın birincil komutu mavidir. Seyrek komutlar `more` (üç nokta) menüsüne, bir düğmenin seçenekleri `menu`'ye yazılır.
2. `record_header`: sade başlık. Kod, ad, durum rozeti ve 1–2 satır meta. Büyük değer kutucukları
   (`figs`) kayıt sayfalarında kullanılmaz. Yeni kayıtta `page_header` kullanılır.
3. `.ax-workarea`: solda `.ax-workarea__main` içinde FastTab'lar (`accordion` + `ax-form-grid`).
   Kaydın önemli değerleri ilk FastTab'ın `summary` özetinde gösterilir; bölüm kapalıyken de görünür.
4. Sağda `factbox_pane` (D365 FactBox bölmesi): yalnızca kayda bağlı gerçek veri varsa (geçmiş,
   bağlı kayıtlar, örnek hesap). Yardım metni için kullanılmaz; açıklama alanın `hint`'ine yazılır.
   Yeni kayıtta ve ayar sayfalarında bölme yoktur.

**Parametre sayfası (ayarlar):** D365 "Parameters" düzeni: birden çok bölüm varsa `parameters` bileşeni, solda bölüm
listesi, sağda seçili bölümün alanları. Tek bölümlü ayar sayfası `accordion` kullanır. Örnek: `addons/stock/resources/views/settings.edge`.

**Rapor sayfası:** `action_pane` → `page_header` → süzgeç (`<form method="GET" class="ax-filterbar">`, beyaz kart) →
özet kutucukları (`.ax-tiles`) → grafik → tablo.

**Gezinme bölmesi:** Ana sayfa, Sık kullanılanlar, Son kullanılanlar ve Modüller. Modüle tıklanınca
bölmenin yanında modül menüsü açılır; sayfalar gruplar halinde, gruplar açılır kapanır, yıldızla sık
kullanılanlara eklenir.

Örnekler: `addons/base/resources/views/finance/{taxes,currencies,payment-terms}/form.edge`,
tasarım önizlemesi `addons/example/resources/views/demo/order.edge`.

## Kendiliğinden gelen davranışlar

Aşağıdakiler ortak bileşenlerden gelir; modül görünümünde kod gerekmez.

- **Liste:** Sütun başlıkları kaydırınca işlem bölmesinin altında sabit kalır; tablo sığmazsa yatay kayar ve ilk sütun
  sabitlenir (`grid_layout.js`). Sıralama para, sayı ve tarihi değerine göre yapar, boş hücre sonda kalır
  (`cell_value.js`); sayı sütununun başlığına `ax-num` yazılır. "Sütunlar" menüsü sütun gizler ve satır yüksekliğini
  değiştirir, seçim tarayıcıda saklanır; satıra tıklamak ilk iki hücredeki bağlantıyı açar (`grid_options.js`).
- **Kayıt formu:** Kaydet simgesi olan sayfada kaydedilmemiş değişiklik işaretlenir ve sayfadan ayrılmadan ya da başka bir
  form gönderilmeden sorulur. Hatalı ya da boş zorunlu alan kapalı bölümdeyse bölüm açılır, odak alana gider
  (`form_guard.js`). İstemeyen form `data-no-guard` taşır.
- **Bildirim:** `?saved=1`, `deleted`, `voided`, `ran` ile dönen sayfadaki tek satırlık başarı şeridi köşe bildirimine
  taşınır ve parametre adresten silinir (`notices.js`). İçinde bağlantı olan şerit yerinde kalır.
- **Sekme adı:** Kayıt sayfasında tarayıcı sekmesi, çalışma sekmesi ve son kullanılanlar numara ve adı gösterir
  (`page_heading.js`).
- **Kısayollar:** Ctrl+S, Alt+N, `/`; liste `?` ile açılır (`shortcuts.js`, `partials/shortcuts_dialog`).
- **Gösterge kartı:** Değeri sıfır olan `stat_card` sönük çizilir ve uyarı rengi almaz.

## Grafikler

`@!ui::components.chart` 27 türü tek veri biçiminden çizer (ADR-0040): zaman, karşılaştırma, pay, akış ve dağılım. Kullanıcı veriye
uyan türler arasında geçer; tabloya çevirir, tam ekran açar, PNG ve CSV indirir, ortalama ve eğilim çizgisi ekler. Seçimi
tarayıcıda hatırlanır. Betik çalışmıyorsa ve yazdırırken yanında tablo vardır.

| Prop | Ne için |
|---|---|
| `items` | Tek seri: `[{ label, value, text?, href?, target? }]`. `href` tıklanınca açılır |
| `labels` + `series` | Aynı eksende birkaç seri: `[{ name, values, hrefs? }]`. Sekizden fazlası "Diğer" olur |
| `measures` | Seçilebilen ölçüler; her biri kendi `items` ya da `series` verisiyle |
| `points` + `axes`, `boxes` | Dağılım ve kutu grafiği |
| `table: { label, values }` | Veriyi bileşenden sonraki tablodan okur; `src` verilirse o sayfadaki tablodan |
| `type`, `target`, `average`, `trend`, `unit`, `digits`, `limit`, `size` | Açılış türü ve ayarları |
| `additive: false` | Toplanamayan ölçü (oran, ortalama): pay grafikleri ve toplam sunulmaz |

Tür veriye uymazsa (eksi değerle halka gibi) uygun olan çizilir. Kurallar `js/lib/chart_model.js`, çizim
`js/lib/chart_option.js` dosyasındadır. Liste sayfalarındaki "Grafik" düğmesi ek kod istemez.

## Fluent 2 eşlemesi

Bileşenlerin durum davranışı (üzerine gelme, basılı, seçili, odak, pasif) [fluent-css](https://github.com/aipx-proto/fluent-css)
örnek alınarak kendi `ax-*` sınıflarımızla yazıldı. Paket bağımlılık olarak eklenmedi: `button`, `input`, `table` gibi
yalın etiketleri doğrudan biçimlendirdiği için modül görünümleriyle çakışır. Lisansı `package.json` dosyasında ISC
olarak yazılıdır, ayrı bir LICENSE dosyası yoktur. Depodaki Aptos fontu ve ikonları alınmadı.

| fluent-css | Atlas | Not |
|---|---|---|
| `button`, `.btn`, `.type-*`, `.selected` | `button` | `selected` → `aria-pressed` |
| `.btn-group` | `button_group` | bölünmüş düğme, alan + düğme; `tabs` `variant: 'pill'` aynı görünümdedir |
| `.input`, `select`, `textarea` | `input`, `select`, `textarea`, `datepicker`, `quick_filter` | ortadan açılan odak çizgisi, alan yüksekliği değişmez |
| `checkbox`, `radio`, `.switch`, `range` | `checkbox`, `radio`, `switch`, `slider` | |
| `.tabs`, `.type-subtle`, `.vertical` | `tabs` (`variant: 'subtle'`, `vertical`), `action_pane` sekmeleri, `.ax-toc` | |
| action bar | `command_bar`, `action_pane` | komutlar tek satırda, 32 px; mavi komut simgeleri korunur |
| `dialog`, `[popover]`, `.menu`, tooltip | `modal`, `popover`, `.ax-menu`, `tooltip` | |
| `details` | `accordion` | |
| `progress`, `.spinner`, `meter` | `progress_bar`, `spinner`, `meter` | |
| `table` | `table`, `data_table` | satır 34 px (Fluent `small`), başlıklar normal kalınlıkta, seçim yalnızca zeminle; yan bölmede açık olan satır solda marka çizgisi taşır |
| `.intent-*` | `alert`, `badge` | renkler Fluent 2 durum paletinden |
| `templates/mainline-overview` kabuğu | `layout`, `topbar`, `sidebar` | D365 gibi üç katman: lacivert üst çubuk (`--ax-hdr-bg`), gri kenar menü (`--ax-nav-bg`), `--ax-canvas` (`#fafafa`) sayfa |
| `.tabs.vertical.type-subtle` (yan menü) | `.ax-nav-item`, `.ax-nav-section` | Fluent `NavDrawer`: 28 px satır (dokunmatikte 40 px), seçimde zemin yok; solda 4×20 px marka çizgisi, kalın yazı ve dolu simge (`--ti-on`) |
| `bg-card border rounded-lg` | `card`, `accordion`, `stat_card`, `table`, `record_header`, `factbox_pane`, `action_pane` | D365 gibi beyaz, gölgeli kart: `--ax-card-shadow` |

Bileşen ölçüleri `@fluentui/react-*` stil dosyalarındandır: alan ve düğme 32 px, kart, düğme, alan ve rozet köşesi 4 px, pencere köşesi 8 px, simge 20 px, yazı boyutları 10, 12, 14, 16, 20, 24, 28. Yalın `<input class="ax-input">` (tablo hücresi, kasa ve atölye ekranı) aynı görünümü alır.

Nötr griler, durum renkleri ve köşeler Fluent 2 `webLightTheme` ve `webDarkTheme` değerleridir; satır yoğunluğu ve %90 ekran ölçeği Atlas'ındır. `css/atlas/tokens.css` tek kaynaktır.

## Kitchen sink

```sh
cd packages/ui
npm run kitchen-sink          # render + Vite dev sunucusu → /kitchen-sink/.out/index.html
npm run kitchen-sink:build    # statik çıktı → kitchen-sink/dist/
```

`render.mjs`, registry'deki her anahtarın sayfada `data-registry-key` ile render
edildiğini doğrular; eksik varsa hata ile çıkar.

## Registry kayıt biçimi

```json
"button": {
  "partial": "ui::components/button",
  "file": "views/components/button.edge",
  "label": "Button",
  "icon": "ti ti-click",
  "category": "actions",
  "fluent": "Button",
  "builder": true,
  "slots": ["main"],
  "props": { "variant": { "type": "enum", "values": ["primary", "secondary"], "default": "primary" } }
}
```

`builder: true` olanlar modül-builder paletinde sürüklenebilir bloklardır. `aliases`
PDF'teki blok adlarını eşler (`kpi-card` → `stat-card`, `form-field` → `form-group`, `section` → `card`).

## Bilinen notlar

- `alert/root` ilkeli `x-data="alert"` kullanıyor ama eski JS'te böyle bir Alpine bileşeni yok
  (eski kodda da kullanılmıyordu). Kitchen sink'te `x-ignore` ile render ediliyor.
- Eski uygulama `legacy-v1` etiketinde korunuyor; bu paket ondan bağımsız çalışır.

## İkonlar ve yazı tipi

- **Kenar menü:** Modül sayfasında yalnız o modülün sayfaları durur, modül alttaki seçiciden değiştirilir. Ana sayfada modüller listelenir; bir modüle tıklanınca modülün bütün menüsü sağda açılır (`js/components/module_nav.js`); klavyede Enter ya da sağ ok açar, sol ok ya da Esc kapatır. Veri yerleşimdeki `#atlas-menus` adasından gelir (`depth`: 0 modül, 1 grup ya da sayfa, 2 sayfa).
- **Tarih alanı:** Takvim Fluent 2 DatePicker düzenindedir (solda günler, sağda aylar). Formlarda `datepicker` kullanın, `input type="date"` değil. Kutuya `16.12.2026` ya da kısaltma yazılır: `b` bugün, `d` dün, `y` yarın, `15`, `1503`, `+30` gün, `+2h` hafta, `+1a` ay, `+1y` yıl. Aşağı ok takvime geçer; Page Up/Down ayı, Shift ile yılı değiştirir; `T` bugünü seçer, `C` temizler.
- **İkonlar:** Fluent UI System Icons (MIT). Bileşenler `<i class="ti ti-<ad>">` sınıfını kullanır; her ad `icons/map.json` içinde bir Fluent ikonuna eşlenir (`"star-filled": "star:filled"` dolu varyantı seçer). `css/icons.css` üretilmiş dosyadır: yeni ikon için `map.json`'a satır ekleyip `npm run icons -w @atlas/ui` çalıştırın. `tests/icons.test.ts`, kodda geçen her `ti-*` adının tanımlı olduğunu denetler.
- **Yazı tipi:** Fluent 2 yaklaşımıyla sistem fontu. Windows'ta Segoe UI Variable / Segoe UI kullanılır (Segoe lisansı web'den dağıtıma izin vermez, bu yüzden paketlenmez). Diğer platformlarda Microsoft'un açık kaynak, Segoe ile aynı ölçülerdeki **Selawik** fontu yüklenir. Kod ve numara alanları: Cascadia Mono / Consolas, yoksa Source Code Pro.
