<div align="center">
  <img src="./public/favicon.svg" width="76" height="76" alt="Atlas ERP Logo" />
  <h1>Atlas ERP</h1>
  <p>
    <strong>Eklenti Tabanlı (Plugin-Oriented), Modüler Kurumsal Kaynak Planlama (ERP) Platformu</strong>
  </p>
  <p>
    <em>AdonisJS 7 · TypeScript · Microsoft Fluent 2 Design System · 17 Bağımsız İş Modülü</em>
  </p>

  <p>
    <img src="https://img.shields.io/badge/AdonisJS-7.5-5A45FF?style=flat-square&logo=adonisjs&logoColor=white" alt="AdonisJS 7" />
    <img src="https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Tailwind_CSS-4.3-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4" />
    <img src="https://img.shields.io/badge/Design_System-Microsoft_Fluent_2-0F6CBD?style=flat-square" alt="Fluent 2" />
    <img src="https://img.shields.io/badge/Architecture-Plugin--Oriented_Modular_Monolith-4F52B2?style=flat-square" alt="Plugin Architecture" />
    <img src="https://img.shields.io/badge/Status-Active_Development_(Pre--Production)-D83B01?style=flat-square" alt="Pre-Production" />
  </p>
</div>

---

> [!NOTE]
> **Geliştirme Durumu:** Atlas ERP aktif olarak geliştirilen, mimari ve tasarım standartları sürekli olgunlaştırılan bir kurumsal ERP platformudur. Şu an **production-ready değildir**; yerel geliştirme, mimari inceleme ve modüler ERP Ar-Ge amaçlıdır.

---

## Genel Bakış

**Atlas ERP**, Odoo'nun eklenti mimarisinden ve **Microsoft Dynamics 365 / Fluent 2** kurumsal tasarım dilinden ilham alan, **plugin bazlı ve sınırsız genişletilebilirlik** odağıyla tasarlanmış modüler bir ERP platformudur.

Sistem **17 adet built-in (yerleşik) iş modülü** ile birlikte gelir; ancak mimari bu modüllerle sınırlı kalmayacak şekilde kurgulanmıştır:
- **Edge.js Çoklu Disk İzolasyonu:** Çekirdek mimari, **Edge.js** adlandırılmış görünüm diskleri (`<slug>::...`) sayesinde her modülün kendi şablonlarını, kendi izole `assets/` (CSS/JS) dosyalarını ve tamamen kendine özel arayüzlerini çekirdeğe dokunmadan geliştirmesine olanak tanır.
- **Built-in Fluent 2 Bileşen Kütüphanesi:** Çekirdekte (`atlas::components/*`) yerleşik olarak sunulan kurumsal UI bileşenleri (`data_table`, `table`, `page_header`, `card`, `stat_card`, `tabs`, `badge`, `button`, `input`, `datepicker`, `empty_state`, `skeleton` vb.) sayesinde yeni modüller tutarlı Fluent 2 deneyimiyle hızla inşa edilebilir.
- **Kendi Kendine Yeten Eklenti Yapısı:** Her modül kendi migrasyonlarını, modellerini, servislerini, rotalarını, yetkilerini, menülerini, ayarlarını, zamanlanmış görevlerini (cron), izole CSS/JS varlıklarını ve global yüzer bileşenlerini (`globalWidgets`) kendi klasörü içinde barındırır.

---

## Ekran Görüntüleri

<div align="center">
  <table>
    <tr>
      <td align="center" width="74%">
        <img src="./docs/screenshots/dashboard-desktop.jpg" alt="Atlas ERP Masaüstü Kontrol Paneli (Microsoft Fluent 2)" />
        <br />
        <sub><strong>Masaüstü Kontrol Paneli</strong> — 17 Aktif Modül, 64px Mica Activity Rail ve Sağ Alt Yüzer Mesajlaşma</sub>
      </td>
      <td align="center" width="26%">
        <img src="./docs/screenshots/dashboard-mobile.jpg" alt="Atlas ERP Mobil Duyarlı Görünüm" />
        <br />
        <sub><strong>Mobil Görünüm</strong> — Alt Navigasyon Dock & Yüzer Mesajlar</sub>
      </td>
    </tr>
  </table>
  <table>
    <tr>
      <td align="center" width="50%">
        <img src="./docs/screenshots/crm-pipeline.png" alt="Atlas ERP CRM Satış Hunisi (Kanban)" />
        <br />
        <sub><strong>CRM & Satış Hunisi</strong> — Ağırlıklı Gelir Tahmini, Sürükle-Bırak Kanban ve Aşama Yönetimi</sub>
      </td>
      <td align="center" width="50%">
        <img src="./docs/screenshots/project-gantt.png" alt="Atlas ERP Proje Gantt Şeması" />
        <br />
        <sub><strong>Proje Yönetimi · Gantt Şeması</strong> — Zaman Çizelgesi, Görev Bağımlılıkları ve İlerleme Takibi</sub>
      </td>
    </tr>
  </table>
</div>

---

## Sistem Mimarisi

Atlas ERP, **Plugin-Oriented Modular Monolith** mimarisiyle tasarlanmıştır. Çekirdek (`app/core/`) hiçbir iş modülüne (CRM, Satış, Stok, Mesajlaşma vb.) doğrudan bağımlı değildir; modüller başlangıçta otomatik keşfedilir, bağımlılık sırasına göre yüklenir ve çalışma zamanında açılıp kapatılabilir.

```mermaid
flowchart TD
    A["1. SCAN<br/>addons/*/manifest.json Keşfi"] --> B["2. VALIDATE<br/>Manifest & Şema Doğrulama"]
    B --> C["3. RESOLVE<br/>Topolojik Bağımlılık Sıralaması"]
    C --> D["4. REGISTER<br/>addon.ts register() Kancaları"]
    D --> E["5. MOUNT<br/>Views · Routes · Menus · Permissions · Settings · Assets · Global Widgets"]
    E --> F["6. BOOT<br/>Aktif Eklentiler boot()"]
    F --> G["7. READY<br/>Event Bus · Outbox Runner · Scheduler"]
```

### Çekirdek Alt Sistemler (`app/core/`)

| Alt Sistem | Konum | Sorumluluk |
| :--- | :--- | :--- |
| **Addon Manager** | `app/core/addons/` | 7 aşamalı eklenti yaşam döngüsü, dinamik Edge disk mount, rota/menü/ayar/yetki toplama, çalışma zamanı aktivasyon/deaktivasyon |
| **Plugin Asset & Widget Engine** | `app/core/addons/manager.ts` & `start/routes.ts` | Eklentilerin kendi `assets/*.css` ve `assets/*.js` dosyalarını `/addon-assets/:slug/*` üzerinden güvenli sunma ve `globalWidgets` enjeksiyonu |
| **RBAC & Security** | `app/core/security/` | Her eklentinin `permissions.json` ile bildirdiği granüler yetkilerin rol/şirket bazlı kontrolü |
| **Multi-Tenancy & Company Context** | `app/core/tenancy/` & `app/middleware/` | Çoklu şirket/şube bağlamı ve kiracı izolasyonu |
| **Commercial Licensing** | `app/core/license/` | HMAC-SHA256 imzalı lisans doğrulama, paket bazlı modül kısıtlaması (`community`, `starter`, `pro`, `enterprise`, `custom`) |
| **Transactional Outbox & Event Bus** | `app/core/events/` | Modüller arası gevşek bağlı (loosely-coupled) olay akışı ve güvenilir asenkron işleme |
| **Audit Trail** | `app/core/audit/` | Tüm kritik iş ve ayar değişikliklerinin merkezi denetim kaydı |
| **Scheduler** | `app/core/addons/scheduler.ts` | Eklentilerin `schedules.json` ile tanımladığı arka plan cron görevleri |

### Proje Dizin Yapısı

```text
atlas/
├── addons/                     # 17 bağımsız iş modülü (Plugin Ekosistemi)
│   ├── base/                   # Çekirdek panel, kullanıcılar, roller, uygulama mağazası, denetim
│   ├── crm/                    # Satış hunisi, aktiviteler, ağırlıklı gelir tahmini
│   ├── discuss/                # Şirket içi mesajlaşma (kendi assets/ CSS+JS & sağ alt yüzer popup)
│   ├── product/                # Ürün kataloğu, varyantlar, fiyat listeleri
│   ├── sales/ · purchase/ · stock/ · invoicing/ · pos/ · mrp/ · hr/ · project/ · ...
│   └── <addon>/
│       ├── manifest.json       # Kimlik, bağımlılıklar, assets ve globalWidgets tanımı
│       ├── addon.ts            # register / boot / activate / deactivate yaşam döngüsü
│       ├── routes.ts           # Modül rotaları (otomatik /<slug> öneki ve auth guard)
│       ├── menus.json          # Dinamik navigasyon ağacı
│       ├── permissions.json    # RBAC yetki tanımları
│       ├── settings.json       # Ayarlar merkezi entegrasyonu
│       ├── migrations/         # Modüle özel veritabanı migrasyonları (otomatik keşfedilir)
│       ├── models/ · services/ · controllers/ · views/
│       └── assets/             # (Opsiyonel) Modüle izole CSS ve JS dosyaları
├── app/
│   ├── core/                   # Çekirdek framework (addons, security, license, audit, events)
│   ├── middleware/             # Auth, RBAC, Addon Guard, Company & Tenant Context
│   └── exceptions/             # Global hata yönetimi (403, 404, 500)
├── resources/
│   ├── css/app.css             # Microsoft Fluent 2 tasarım tokenları (Light & Dark Mode)
│   ├── js/app.js               # Alpine.js store'ları, Fluent DataGrid, View→Edit motoru, Turbo
│   └── views/                  # Ortak App Shell (topbar, icon_rail, sidebar) & UI bileşenleri
├── database/                   # Çekirdek migrasyonlar ve kapsamlı demo seeder
└── tests/                      # Japa fonksiyonel, RBAC, UI smoke ve ERP parite testleri
```

---

## 17 Aktif İş Modülü

| Kategori | Modül (`slug`) | Öne Çıkan Özellikler |
| :--- | :--- | :--- |
| **Çekirdek & Yönetim** | `base`, `platform_admin` | Kontrol paneli, uygulama mağazası, rol/yetki (RBAC), çoklu şirket, denetim kayıtları, kiracı yönetimi |
| **İletişim & İşbirliği** | `discuss` | Ekip kanalları (`#Genel`, `#Duyurular`), 1-1 DM, okunmamış takibi, izole CSS/JS ve **tüm sayfalarda sağ alt yüzer sohbet penceresi** |
| **CRM & Satış** | `contacts`, `crm`, `sales`, `pos`, `portal` | 360° cari yönetimi, Kanban satış hunisi, CRM aktiviteleri & ağırlıklı kota analitiği, teklif/sipariş dönüşümü, POS kasa, B2B müşteri portalı |
| **Tedarik & Envanter** | `product`, `purchase`, `stock` | Ürün şablonları & varyant matrisi, fiyat listeleri, satın alma siparişleri, çoklu depo, lot/seri no & SKT izlenebilirliği, transferler |
| **Finans** | `invoicing` | Müşteri & tedarikçi faturaları, yevmiye fişleri, muhasebe hesap planı, banka ekstreleri |
| **Üretim & Kalite** | `mrp`, `quality` | Ürün reçeteleri (BOM), üretim emirleri, iş merkezi OEE analizi, kalite kontrol noktaları |
| **İnsan & Operasyon** | `hr`, `project`, `helpdesk` | Personel özlük, izin & masraf yönetimi, bordro, proje/görev/zaman çizelgesi, SLA takipli destek masası |

---

## Tasarım Sistemi & UI/UX Mühendisliği (Microsoft Fluent 2)

Arayüz, **Microsoft Fluent 2 Design System** ve **Dynamics 365** kurumsal ergonomisi baz alınarak inşa edilmiştir:

- **Uygulama Kabuğu (App Shell):** 52px Solid Global Header (tek sabit sidebar kontrolü, esnek `Ctrl+K` global komut araması, bağlamsal hızlı kayıt, bildirim ve profil menüsü) + 64px Mica Activity Rail + 228px bağlamsal alt menü.
- **4 Resmi Fluent 2 Materyali:** Solid, Mica, Acrylic (yüzer menü/popover) ve Smoke (modal karartma).
- **Kapsamlı Light & Dark Mode:** Fluent 2 `webDarkTheme` nötr yüzey kademeleri (`#141414` → `#1F1F1F` → `#292929` → `#2E2E2E`) ve WCAG Reduced Motion (`no-motion`) desteği.
- **Global Görüntüleme → Düzenleme Modu (`data-fluent-record-form`):** Mevcut kayıt ekranları yanlışlıkla veri değişimini önlemek için salt okunur açılır; **Düzenle** ile kilit açılır, **Vazgeç / Esc** ile değişiklikler geri alınır.
- **Fluent 2 DataGrid Sütun Filtreleme & Sıralama:** Tüm tablolarda sütun başlığından sıralama (`A→Z` / sayısal), sütun içi arama, akıllı kardinaliteli çoklu seçim (kategorik sütunlarda anında checkbox, tekil sütunlarda arama sonrası lazy render) ve kaldırılabilir aktif filtre çipleri.
- **Spa Hissinde SSR:** **Hotwire Turbo Drive** + **Alpine.js** ile tam sayfa yenilemesi olmadan hızlı gezinme.

---

## Kullanılan Teknolojiler

| Katman | Teknoloji |
| :--- | :--- |
| **Backend Framework** | [AdonisJS 7.5](https://adonisjs.com/) · Node.js (`>= 24`) · TypeScript 6 |
| **ORM & Veritabanı** | Lucid ORM 22 · SQLite (`better-sqlite3`, geliştirme) · PostgreSQL (kurumsal profil) |
| **Şablon & Doğrulama** | Edge.js 6.5 (çoklu disk eklenti mount) · VineJS 4.4 · AdonisJS Auth / Session / Shield (CSRF) |
| **Frontend & Etkileşim** | Tailwind CSS 4.3 · Vite 8.2 · Alpine.js 3.16 · Hotwire Turbo 8 · SortableJS · Tabler Icons |
| **Kalite & Test** | Japa Test Runner 5 · ESLint 10 · Prettier 3 · TypeScript `tsc --noEmit` |

---

## Kurulum & Çalıştırma

### Gereksinimler
- **Node.js** `>= 24.0.0`
- **npm** `>= 10`

### 1. Projeyi Klonlayın ve Bağımlılıkları Kurun

```bash
git clone https://github.com/mehmetseezer/atlasERP.git
cd atlasERP
npm install
```

### 2. Ortam Değişkenlerini Hazırlayın

```bash
cp .env.example .env
node ace generate:key
```

### 3. Veritabanı Migrasyonları ve Demo Verilerini Yükleyin

Tüm çekirdek ve 17 eklentiye ait migrasyonlar otomatik keşfedilerek uygulanır:

```bash
node ace migration:run
node ace db:seed
```

### 4. Geliştirme Sunucusunu Başlatın

```bash
npm run dev
```

Uygulama varsayılan olarak `http://localhost:3333` adresinde açılır.

---

## Faydalı Komutlar

| Komut | Açıklama |
| :--- | :--- |
| `npm run dev` | HMR destekli geliştirme sunucusunu başlatır |
| `npm run typecheck` | TypeScript tip denetimini (`tsc --noEmit`) çalıştırır |
| `npm run lint` | ESLint + Prettier kurallarını denetler |
| `npm test` | Japa test paketini çalıştırır |
| `npm run verify` | `typecheck` + `lint` + `test` doğrulamasını art arda çalıştırır |
| `npm run build` | Vite asset derlemesi ve production TypeScript çıktısını üretir |

---

## Genişletilebilirlik Vizyonu & Yol Haritası

Atlas ERP, yalnızca 17 built-in modülden oluşan kapalı bir uygulama değil, **üzerine yeni iş uygulamaları inşa edilebilen bir kurumsal platform** olarak tasarlanmaktadır:

- **Module Builder (Planlanan):** İlerleyen güncellemelerde, çekirdekte halihazırda **built-in** olarak bulunan Fluent 2 UI bileşen setini (`atlas::components/*`) ve standart eklenti şablonlarını kullanan bir **Module Builder** eklenecektir. Bu sayede kullanıcılar ve geliştiriciler kendi iş süreçlerine özel modülleri kolayca tasarlayıp sisteme dahil edebilecektir.
- **Modüller Arası Özellik İçe Aktarımı (Cross-Module Composition):** Topolojik bağımlılık çözümleyici (`depends`) ve servis/olay mimarisi genişletilerek, özel bir modülün başka modüllerin modellerini, iş servislerini, aksiyonlarını ve arayüz parçalarını doğrudan import edip kendi içinde yeniden kullanabilmesi hedeflenmektedir.
- **Sıfır Çekirdek Bağımlılığı:** Her yeni modül kendi Edge.js görünüm diskine (`<slug>::`), kendi `assets/` CSS/JS paketine ve kendi `globalWidgets` uzantılarına sahip olduğu için, çekirdeği değiştirmeden tamamen özgün ekranlar ve etkileşimler geliştirilebilir.

---

## Yeni Bir Eklenti (Addon) Nasıl Eklenir?

`addons/<yeni_modul>/` klasörü altında bir `manifest.json` oluşturmanız yeterlidir — çekirdek sistem eklentiyi bir sonraki açılışta otomatik keşfeder:

```json
{
  "name": "Örnek Modül",
  "slug": "example",
  "version": "1.0.0",
  "icon": "ti ti-puzzle",
  "color": "#0f6cbd",
  "active": true,
  "installable": true,
  "application": true,
  "depends": { "base": "^1.0.0" },
  "routes": ["routes.ts"],
  "menus": ["menus.json"],
  "permissions": ["permissions.json"],
  "assets": {
    "styles": ["assets/example.css"],
    "scripts": ["assets/example.js"]
  },
  "globalWidgets": ["example::partials/floating_widget"]
}
```

---

<div align="center">
  <sub>Atlas ERP · Plugin-Oriented Modular ERP Architecture</sub>
</div>
