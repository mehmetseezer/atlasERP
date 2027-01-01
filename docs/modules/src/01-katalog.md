# Kısım I · Ortak kurallar {.unnumbered .part}

# Modül kataloğu

## Dağıtım modeli ve lisans

ADR-0013 gereği her müşteri **kendi sunucusunda, ayrı bir kurulum** olarak çalışır. Bir kurulumda birden fazla şirket (tüzel kişi) bulunabilir; veri şirket bazında ayrılır (`company_id`, Mimari Kitapçık 7.4). Müşteri satın aldığı modülleri kurar; kurulmayan modül menüde, izin listesinde, olay aboneliklerinde ve veritabanında görünmez.

Modül kurulumu `atlas modules:install <id> --enable` komutuyla yapılır. Kurulum, manifest doğrulaması, bağımlılık çözümü ve migration'ları tek transaction içinde çalıştırır (Mimari Kitapçık 5.2, 7.7). Bir modülün zorunlu bağımlılığı kurulu değilse kurulum reddedilir; opsiyonel bağımlılık yoksa ilgili özellikler kapalı çalışır ve arayüzde gizlenir.

## Yerleşik modül listesi

Aşağıdaki 20 modül yerleşik olarak geliştirilir. **Katman**, yazım önceliğini ve ürün paketini belirtir.

| Bölüm | Kimlik | Ad | Katman | Kısa tanım |
|---|---|---|---|---|
| 10 | `base` | Temel | 1 · Çekirdek | Şirket, kullanıcı, rol, para birimi, ülke, ölçü birimi, vergi tanımı, numara serisi, ortak ayarlar |
| 11 | `contacts` | Cariler | 1 · Çekirdek | Müşteri, tedarikçi ve diğer iş ortakları; adres, iletişim kişisi, banka hesabı, risk limiti |
| 12 | `product` | Ürünler | 1 · Çekirdek | Ürün ve hizmet ana verisi, varyant, birim çevrimi, barkod, kategori, fiyat listesi |
| 13 | `stock` | Stok ve depo | 1 · Çekirdek | Depo, lokasyon, stok hareketi, rezervasyon, lot/seri, sayım, transfer, maliyetlendirme |
| 14 | `sales` | Satış | 1 · Çekirdek | Teklif, sipariş, sevk talebi, iade, satış fiyatlandırma ve iskonto |
| 15 | `purchase` | Satın alma | 1 · Çekirdek | Talep, teklif toplama, sipariş, mal kabul talebi, tedarikçi fiyatı, iade |
| 16 | `finance` | Finans | 1 · Çekirdek | Fatura, cari hesap, kasa, banka, çek ve senet, tahsilat ve ödeme, mutabakat |
| 17 | `accounting` | Genel muhasebe | 1 · Çekirdek | Tek Düzen Hesap Planı, yevmiye fişi, dönem, KDV ve beyan hazırlığı, mali tablolar |
| 18 | `edocument` | e-Belge | 2 · Türkiye | e-Fatura, e-Arşiv, e-İrsaliye, e-Müstahsil, e-SMM; entegratör bağlantısı |
| 19 | `crm` | Müşteri ilişkileri | 2 · İlişki | Aday, fırsat hunisi, aktivite, kampanya, teklife dönüşüm |
| 21 | `assets` | Sabit kıymetler | 2 · Finans | Demirbaş kartı, amortisman, yeniden değerleme, satış ve hurdaya ayırma |
| 22 | `hr` | İnsan kaynakları | 3 · Operasyon | Personel özlük, organizasyon, pozisyon, izin, zimmet, belge |
| 23 | `payroll` | Bordro | 3 · Operasyon | Ücret, puantaj, bordro hesaplama, SGK ve muhtasar hazırlığı, ödeme |
| 24 | `project` | Proje | 3 · Operasyon | Proje, görev, kilometre taşı, zaman kaydı, bütçe ve faturalama |
| 25 | `helpdesk` | Destek | 3 · Operasyon | Talep (bilet), SLA, ekip, bilgi bankası, müşteri yanıtı |
| 26 | `manufacturing` | Üretim | 3 · Operasyon | Ürün ağacı, rota, iş merkezi, iş emri, sarf ve üretim bildirimi, MRP |
| 27 | `maintenance` | Bakım | 3 · Operasyon | Ekipman, periyodik bakım planı, arıza ve bakım iş emri |
| 28 | `quality` | Kalite | 3 · Operasyon | Kontrol planı, muayene, uygunsuzluk, karantina, DÖF |
| 29 | `fleet` | Filo | Sonraya | Araç, sürücü, yakıt, bakım, sigorta ve muayene takibi |
| 30 | `pos` | Perakende satış | Sonraya | Kasa ekranı, vardiya, ÖKC entegrasyonu |
| 31 | `portal` | Müşteri portalı | Sonraya | Müşterinin teklif, sipariş, fatura ve talebini görmesi |
| 32 | `logistics` | Nakliye | Sonraya | Taşıma işi, sefer, nakliyeci, dış araç ve şoför, belge süresi, sefer kârı |

Bölüm 20, modüller arası belge akışlarını uçtan uca anlatır (satıştan tahsilata, satın almadan ödemeye, üretimden stoğa).

## Çıkarılan ve yeniden adlandırılan modüller

| Eski modül | Karar | Gerekçe |
|---|---|---|
| `discuss` | Çıkarıldı | Ekip sohbeti ERP modülünün işi değildir. Kayıt üzerindeki yazışma ortak etkinlik akışıdır (3.6); bildirimler Core'a aittir. |
| `platform_admin` | Çıkarıldı | Çok kiracılı SaaS yönetimi ADR-0013 ile gereksizdir. Kurulum yönetimi CLI ve `base` kurulum ekranlarındadır. |
| `invoicing` | `finance` ve `accounting` olarak ayrıldı | Fatura, cari, kasa, banka ve çek/senet muhasebe bilgisi olmayan işletmelerde de kullanılır. Genel muhasebe ayrı modüldür. |
| `mrp` | `manufacturing` olarak yeniden adlandırıldı | Mimari Kitapçık 11.4: modül kimliği yerleşik iş adıdır. MRP, üretim modülünün bir işlevidir. Bakım tabloları `maintenance` modülüne taşındı. |
| `hr` (bordro dahil) | `hr` ve `payroll` olarak ayrıldı | Bordro mevzuatı yıllık değişir; İK'dan bağımsız sürümlenmelidir. |

## Modül olmayan ortak yetenekler

Aşağıdaki yetenekler modül değildir; Core veya `base` tarafından sağlanır ve her modül kullanır. Ayrıntıları Bölüm 3–5 ve 8'dedir.

| Yetenek | Sağlayan | Bölüm |
|---|---|---|
| Numara serileri | Core (`core_sequences`) + `base` tanım ekranı | 4.5 |
| Onay akışı | `base` (onay motoru) | 5.3 |
| Etkinlik akışı, yorum, takipçi | Core (audit) + `base` | 3.6 |
| Ekler | Core dosya deposu + `base` | 3.6 |
| Bildirimler | Core (outbox → Transmit) | 3.7 |
| Özel alanlar | Core extension point (ADR-0010) | 4.8 |
| İçe ve dışa aktarma | Core import/export altyapısı | 8.3 |
| Raporlama | Read model ve yayımlanmış view (ADR-0006) | 8 |
| Module builder | Geliştirici aracı (Mimari Kitapçık 14.4) | 3.9 |

# Bağımlılık haritası

## Kural

1. Bağımlılık (zorunlu veya opsiyonel) yalnızca **daha temel** bir modüle yönelebilir. Bir modül, kendisinden sonra gelen bir modülü hiçbir şekilde bilmez.
2. **Üstteki modül alttakine komut verir, alttaki modül olay yayınlar.** Örnek: `sales`, stok modülüne `stock.CreateDeliveryOrder` komutunu gönderir; sevk tamamlanınca `stock` modülü `stock.delivery-done.v1` olayını yayınlar ve `sales` bu olayı dinleyerek sevk edilen miktarı günceller. Böylece `stock` satışı bilmez.
3. **Akış aşağıdan yukarı tüketiliyorsa olay kullanılır.** Muhasebe gibi tüketici modüller (`accounting`) kaynak modülleri opsiyonel bağımlılık olarak bildirir ve yalnızca olaylarını dinler. Kaynak modüller muhasebeyi bilmez.
4. Başka modülün verisini okumak yalnızca o modülün `contracts` klasöründeki sorgularla olur (Mimari Kitapçık 4.6). Başka modülün tablosuna SQL yazmak, JOIN atmak ve modelini import etmek yasaktır; CI'da dependency-cruiser ve manifest–import denetimiyle engellenir.
5. Opsiyonel bağımlılık kurulu değilse ilgili özellik kapanır. Kod `ctx.modules.has('stock')` ile kontrol eder; arayüz ilgili alan ve düğmeleri göstermez.
6. Döngüsel bağımlılık, opsiyonel olsa bile yasaktır; resolver döngü bulursa kurulum reddedilir (Mimari Kitapçık 5.2: opsiyonel bağımlılık varsa sıraya katılır).
7. Bir modülün ekranına başka modülün bilgisi gerekiyorsa (örneğin fatura ekranında e-belge durumu), bilgiyi gösteren modül **arayüz genişleme noktasına** panel ekler (Mimari Kitapçık 11.2). Fatura modülü e-belge modülünü bilmez.

## Harita

![Modül bağımlılık haritası](deps.svg)

| Modül | Zorunlu | Opsiyonel | Komut verdiği modüller | Dinlediği olaylar |
|---|---|---|---|---|
| `base` | yok | yok | yok | yok |
| `contacts` | base | yok | yok | yok |
| `product` | base | yok | yok | yok |
| `stock` | base, product | contacts | yok | yok |
| `finance` | base, contacts | product | yok | yok |
| `sales` | base, contacts, product | stock, finance | stock, finance | stock.delivery-done, stock.return-received, finance.invoice-posted, finance.invoice-cancelled |
| `purchase` | base, contacts, product | stock, finance | stock, finance | stock.receipt-done, stock.return-shipped, stock.transfer-cancelled, stock.subcontract-changed, finance.invoice-posted, finance.invoice-cancelled |
| `accounting` | base, finance | stock, assets, payroll | yok | finance.\*-posted, finance.\*-cancelled, stock.valuation-posted, assets.depreciation-posted, assets.disposed, payroll.payroll-posted |
| `edocument` | base, contacts, finance | stock | finance, stock (gelen kutusundan dönüştürme) | finance.invoice-posted, finance.invoice-cancelled, stock.delivery-done |
| `crm` | base, contacts | product, sales | sales | sales.quotation-sent, sales.quotation-won, sales.quotation-lost, sales.order-confirmed |
| `assets` | base, finance | yok | finance (satış faturası) | finance.invoice-posted (sabit kıymet satırı) |
| `hr` | base | yok | yok | yok |
| `payroll` | base, hr | finance | finance | hr.employee-hired, hr.employee-terminated, hr.leave-approved |
| `project` | base, contacts | hr, sales, finance | finance | sales.order-confirmed, hr.leave-approved, finance.invoice-cancelled |
| `helpdesk` | base, contacts | hr, sales, project | project | sales.order-confirmed |
| `manufacturing` | base, contacts, product, stock | sales, hr | stock | stock.receipt-done, stock.delivery-done, stock.transfer-cancelled, sales.order-confirmed, sales.order-cancelled |
| `maintenance` | base | stock, assets, manufacturing | stock, manufacturing | manufacturing.workcenter-down |
| `quality` | base, product | stock, purchase, manufacturing | stock | stock.receipt-done, manufacturing.operation-done, stock.delivery-requested |
| `fleet` | base | hr, assets, finance | finance | yok |
| `logistics` | base, contacts, finance, fleet | yok | finance | yok |
| `pos` | base, contacts, product, stock, finance | edocument | stock, finance, edocument | yok |
| `portal` | base, contacts | sales, finance, helpdesk | sales, helpdesk | yok |

"edocument" satırındaki "durum geri bildirimi", e-belge durumunun fatura kaydına yazılması değildir; fatura modülü e-belge modülünü bilmez. Durum `edocument` tablolarında tutulur ve fatura ekranında genişleme noktası paneliyle gösterilir (kural 7). Aynı şekilde `finance` sevk durumunu bilmez.

## Başlatma sırası

Resolver yukarıdaki grafı topolojik sıralar; eşit seviyedekiler alfabetik dizilir (Mimari Kitapçık 5.2). Tam kurulumda başlatma seviyeleri şöyledir: (1) base · (2) contacts, hr, product · (3) finance, stock · (4) assets, edocument, payroll, purchase, sales · (5) accounting, crm, fleet, manufacturing, pos, project · (6) helpdesk, logistics, maintenance, quality · (7) portal. Bir modülün seviyesi, zorunlu ve opsiyonel bağımlılıklarının en yükseğinden bir fazladır; örneğin accounting, opsiyonel olarak dinlediği assets ve payroll dördüncü seviyede olduğu için beşinci seviyededir.

## Yazım sırası

Yazım sırası bağımlılık sırasından farklıdır; ilk üç modül **referans modül** olarak elle yazılır ve module builder bu üçünden çıkan kalıplarla yapılır.

1. `base` (inceltilmiş hali, Aşama 6 kimlik ve yetki ile birlikte)
2. `contacts`, `product` — referans modül 1 ve 2
3. `sales` — referans modül 3, ilk olay yayıncısı
4. **Module builder** (3.9)
5. `stock`, `purchase`, `finance`, `accounting`
6. `edocument`, `crm`, `assets`
7. `hr`, `project`, `helpdesk`, `manufacturing`, `maintenance`, `quality`, `payroll`
8. `fleet`, `logistics`, `pos`, `portal`
