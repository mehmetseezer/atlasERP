# Modül anatomisi ve arayüz kalıpları

## Klasör yapısı ve manifest

Her modül Mimari Kitapçık 4.3'teki klasör ağacını birebir izler. Bu kitapçıktaki modül bölümleri yalnızca **içeriği** tanımlar; yapı aynıdır:

| Klasör | Modül bölümündeki karşılığı |
|---|---|
| `contracts/commands`, `contracts/queries`, `contracts/dto` | "Sözleşmeler · komutlar ve sorgular" tablosu |
| `contracts/events` | "Sözleşmeler · olaylar" tablosu (her olay `<ad>.v<n>.ts`) |
| `registration/permissions.ts` | "İzinler" tablosu |
| `registration/navigation.ts` | "Ekranlar ve menü" başlığı |
| `registration/extension-points.ts` | "Genişleme noktaları" maddesi |
| `domain/models` | "Varlıklar" tablosu (aggregate kökleri kalın yazılmıştır) |
| `infrastructure/migrations` | Varlık tablolarının fiziksel şeması |
| `application/event-handlers` | "Dinlediği olaylar ve tepkiler" maddesi |
| `resources/views` | "Ekranlar" başlığındaki sayfalar |

Manifest (`module.json`) her modülde şu alanları eksiksiz taşımalıdır: `id`, `name`, `version`, `entry`, `trust` (yerleşik modüllerde `internal`), `platform`, `dependencies.required`, `dependencies.optional`, `capabilities`, `data.tablePrefix`, `data.tables` (her tablo için `scope`: `company` veya `global`), `events.publishes`, `events.subscribes`, `permissions`. Manifestte bildirilmeyen tabloya migration yazmak, bildirilmeyen olayı yayınlamak ve bildirilmeyen izni kullanmak arch:check'te hatadır.

## Adlandırma

| Kavram | Kural | Örnek |
|---|---|---|
| Modül kimliği | Küçük harf, tekil, yerleşik iş adı | `stock` (Inventory değil) |
| Tablo | `<modül>_<çoğul_ad>` | `sales_order_lines` |
| Kolon | snake_case; dış anahtar `<varlık>_id` | `customer_id`, `warehouse_id` |
| İzin | `<modül>.<kaynak>.<eylem>` | `sales.order.confirm` |
| Integration event | `<modül>.<olay>.v<n>`; olay geçmiş zaman, kebab-case | `stock.delivery-done.v1` |
| Komut | Fiil + nesne, PascalCase | `ConfirmSalesOrder` |
| Sorgu | Get/List/Find + nesne | `GetCustomerCredit` |
| Route adı | `<kaynak>.<eylem>` | `orders.show` |
| URL | `/<modül>/<kaynak-çoğul>/...`, Türkçe değil İngilizce | `/sales/orders/:id` |
| Belge numarası öneki | Türü anlatan 2–3 harf + yıl + sıra | `SS-2026-000148` |

Arayüz metinleri Türkçedir ve `resources/lang/tr` altında tutulur. Kod, tablo, izin, olay ve URL adları İngilizcedir.

## Standart eylem adları

İzinlerde ve komutlarda aynı eylem için aynı kelime kullanılır:

| Eylem | Anlamı |
|---|---|
| `read` | Listeyi ve kaydı görme |
| `create` | Yeni taslak kayıt oluşturma |
| `update` | Taslak veya düzenlenebilir durumdaki kaydı değiştirme |
| `delete` | Yalnızca taslak kaydı silme (mali kayıtlar silinmez, bkz. 4.6) |
| `confirm` | Taslağı onaylanmış/geçerli duruma alma |
| `approve` | Onay akışında onay verme |
| `cancel` | Onaylı kaydı iptal etme (ters kayıt üreterek) |
| `post` | Mali etkisi olan kaydı deftere işleme |
| `export` | Dışa aktarma |
| `import` | İçe aktarma |
| `manage` | Modülün kurulum ve ayar ekranları |
| `report` | Modül raporlarını görme |

## Ekran kalıpları

Bütün modüller kurumsal-v4 tasarımındaki dört sayfa kalıbını kullanır. Her kalıbın karşılığı olan bileşenler `@atlas/ui` paketindedir; modül kendi CSS'ini veya kendi bileşenini yazmaz. Yeni bir ihtiyaç doğarsa bileşen önce `@atlas/ui`'ye eklenir.

| Kalıp | Ne zaman | Bileşenler |
|---|---|---|
| **Çalışma alanı** | Modülün giriş sayfası; kullanıcının bekleyen işlerini gösterir | `action_pane`, `page_header`, `stat_card` (kutucuk), `data_table` sekmeli listeler, `link_list`, `card` |
| **Liste** | Bir varlığın kayıtları | `action_pane`, `page_header` (görünüm seçici), `data_table` (hızlı filtre, çipler, yoğunluk, alt toplam), `pagination` |
| **Kayıt** | Tek kaydın ayrıntısı ve düzenlenmesi | `action_pane`, `record_header` (kimlik bandı, süreç adımları, özet rakamlar), `alert`, `accordion` (açılır bölümler, kapalıyken özet), `field_group`, `data_table` (satırlar), `totals`, `context_panel` |
| **Yeni kayıt** | Yeni kayıt oluşturma; **tam sayfa**dır | Kayıt kalıbı ile aynı; numara "kayıtta verilecek" yazar, süreç ilk adımdadır |

Kurallar:

1. Yeni kayıt ve düzenleme **tam sayfada** yapılır. Modal yalnızca kısa onaylar (silme, iptal gerekçesi, tek alanlı işlemler) için kullanılır. Yan çekmece (drawer) kullanılmaz.
2. İşlem bölmesi kümeleri her modülde aynı sırayla dizilir: **Kayıt** (Yeni, Düzenle, Sil), **Onay** (Onayla, Reddet, Devret), **Süreç** (modüle özgü: Sevk et, Faturala…), **Çıktı** (Yazdır, E-posta, Excel). Kullanıcının izni olmayan düğme gösterilmez; durumu uygun olmayan düğme pasif gösterilir ve üzerine gelindiğinde nedeni yazar.
3. Liste filtreleri sunucu tarafındadır. Hızlı filtre tek kolona bağlıdır ve **"ile başlar"** eşleşmesi kullanır (`?qf=<alan>&q=<değer>`); bu eşleşme indeksle çalışır. Genel "her yerde ara" kutusu yoktur. Kolon başlığındaki filtreler yalnızca ekrandaki sayfaya uygulanır.
4. Her liste en az şu kayıtlı görünümleri sunar: "Benim kayıtlarım", "Açık kayıtlar", "Tümü". Kullanıcı kendi görünümünü kaydedebilir (Aşama 6 sonrası).
5. Kayıt sayfasının sağındaki bağlam panelinde en az üç sekme bulunur: **Bilgi** (ilişkili kayıt özetleri), **Etkinlik** (zaman çizelgesi ve yorumlar), **Ekler**.
6. Kimlik bandındaki süreç adımları kaydın durum makinesinden üretilir; elle yazılmaz.
7. Tutarlar sağa hizalı, tabular rakamla; kodlar (belge no, hesap no, depo kodu) eşaralıklı yazı tipiyle gösterilir. Tarihler GG.AA.YYYY, saatler kullanıcının saat diliminde gösterilir (`formatDateTime`).
8. Mobilde liste kart görünümüne, işlem bölmesi yatay kaydırılabilir şeride döner. Mobilde yalnızca okuma, onay ve basit kayıt işlemleri hedeflenir.

## Çalışma alanı içeriği

Her modülün çalışma alanında şunlar bulunur:

- **Özet kutucukları:** Kullanıcının harekete geçmesi gereken sayılar ("Onayımı bekleyen", "Geciken", "Bugün"). En fazla altı kutucuk; vurgulu kutucuk (mavi) en önemli iştir, uyarı kutucuğu (bakır şerit) risktir.
- **Sekmeli iş listeleri:** Kutucuklarla aynı süzgeçlerin listeleri.
- **Bağlantı listesi:** Listeler, Raporlar, Kurulum başlıkları altında modülün bütün sayfaları.

## Etkinlik akışı, yorum ve ekler

Her aggregate kökü ortak etkinlik akışına bağlıdır. Akış şu kayıtları gösterir:

- Durum değişiklikleri ve onay adımları (audit'ten otomatik).
- Alan değişiklikleri: alan, eski değer, yeni değer, kullanıcı, zaman (audit'ten otomatik, Mimari Kitapçık 8.11).
- Kullanıcı yorumları; `@kullanıcı` ile bahsetme bildirim üretir.
- Sistem notları (örneğin "e-Fatura GİB'e iletildi").

Ekler Core dosya deposunda tutulur; kayıt silinemediği sürece ek de silinemez, yalnızca gizlenir. İzin verilen dosya türleri ve azami boyut kurulum ayarıdır.

## Bildirimler

Bildirimler outbox üzerinden üretilir ve Transmit ile canlı iletilir (Mimari Kitapçık 14.5). Her modül bölümünde "Bildirimler" maddesi, hangi olayda kime bildirim gideceğini yazar. Kullanıcı bildirim tercihlerini (uygulama içi, e-posta) olay türü bazında kapatabilir; onay talepleri kapatılamaz.

## Test ve kabul

Her modül şu test katmanlarını eksiksiz içermelidir (Mimari Kitapçık 10.1):

| Katman | Kapsam |
|---|---|
| Birim | Domain kuralları, durum geçişleri, hesaplamalar (vergi, iskonto, maliyet) |
| Entegrasyon | Komut ve sorgu işleyicileri gerçek SQLite ile; şirket kapsamı; idempotency |
| Sözleşme | Yayınlanan her olayın şeması; dinlenen her olayın işlenmesi (tekrar gelen olay etkisizdir) |
| HTTP uçtan uca | Her sayfanın izinli kullanıcıyla 200, izinsizle 403, oturumsuzla 401 döndüğü; formların doğrulama hataları |
| Mimari | Başka modülün tablosuna erişim yok; contracts dışı import yok |

Modül bölümlerindeki "Kabul kriterleri" maddeleri, bu testlerin hangi iş senaryolarını kanıtlaması gerektiğini yazar. Bir modül, kabul kriterlerinin tamamı otomatik testle kanıtlanmadan "tamamlandı" sayılmaz.

## Module builder

Module builder, referans modüllerden (contacts, product, sales) çıkarılan kalıpları üreten bir geliştirici aracıdır. Çalışma zamanında son kullanıcının modül tasarlaması değildir; çıktısı repoya commit edilen kaynak koddur. İlk sürümde şunları üretir:

- Manifest, klasör ağacı, izin ve menü kayıtları.
- Bir varlık için migration, Lucid modeli, mapper, repository, domain modeli.
- Oluştur/güncelle/sil/onayla komutları, liste ve kayıt sorguları, doğrulayıcılar.
- Liste, kayıt ve yeni kayıt sayfaları (Bölüm 3.4'teki kalıplarla), alan tipinden bileşen eşlemesi.
- Durum makinesi tanımından süreç adımları ve işlem bölmesi düğmeleri.
- Satırlı belge: başlık, satırlar, satır tutarı ve belge toplamları. Vergi, maliyet ve denge kuralı `domain/` içine elle yazılır.
- Modüller arası erişim: bağlı kaydın bilgisi, düğmeyle başka modülün komutu, olay dinleyicisi, panel ve panel yuvası, onaya gönderme. Hepsi Bölüm 1'deki bağımlılık kurallarına uyar ve yalnızca `contracts` üzerinden geçer.
- Liste raporu: dönem, süzgeç, gruplama, grafik, toplam ve CSV. Kâr ve yaşlandırma gibi ölçüler elle yazılır.
- Görünüm ve otomasyon: kanban panosu, takvim, etkinlik akışı, kendi kayıtları kuralı, olay yayımlama, bildirim, günlük hatırlatma, iki sayının çarpımı, bağlı kayda göre zorunlu alan ve özel alanlar.
- Sayfa: bölüm, kutucuk, tablo, grafik ve süzgeçlerden sürükle-bırak tasarlanır; verisini yalnızca sorgu yolundan okur.
- Test iskeletleri (yukarıdaki beş katman).

Builder'ın görsel düzenleyicisi Mimari Kitapçık 14.4'teki SortableJS + Turbo Frames yaklaşımıyla yapılır. Builder üretmediği iş kuralını (vergi hesabı, maliyetlendirme) üretmiş gibi göstermez; bu kısımlar `TODO` değil, derlenmeyen bir yer tutucu olarak bırakılır ki unutulmasın.
