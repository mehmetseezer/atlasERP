# Ortak veri kuralları

## Şirket kapsamı

- İş verisi taşıyan her tablo `company_id` kolonu taşır ve manifestte `scope: "company"` olarak bildirilir. Scoped Repository, her sorguya şirket koşulunu ekler; elle `company_id` yazmak gerekmez ve yasaktır (Mimari Kitapçık 7.4).
- Şirketler arası paylaşılan ana veri yalnızca şu tablolardır ve `scope: "global"` bildirilir: ülke, il/ilçe, para birimi, ölçü birimi kataloğu, vergi dairesi listesi, banka listesi. Bunların sahibi `base` modülüdür.
- Cari, ürün ve depo şirket bazındadır. Aynı kurulumdaki iki şirket aynı müşteriyle çalışıyorsa iki ayrı cari kartı vardır. Şirketler arası ortak cari, ileride ayrı bir karar (ADR) gerektirir.

## Kimlik, sürüm ve zaman

| Kural | Uygulama |
|---|---|
| Birincil anahtar | ULID, `TEXT` (Mimari Kitapçık 6.2). Kullanıcıya ULID gösterilmez; belge numarası veya kod gösterilir. |
| Kod alanları | Cari kodu, ürün kodu, depo kodu gibi iş kodları şirket içinde benzersizdir (`UNIQUE(company_id, code)`). |
| Eşzamanlılık | Aggregate köklerinde `version` kolonu (optimistic concurrency). Çakışmada kullanıcıya "Bu kayıt siz düzenlerken değişti" mesajı ve farklar gösterilir. |
| Zaman damgası | `created_at`, `updated_at`, `created_by`, `updated_by` her tabloda. UTC, ISO-8601 `TEXT`. |
| İş tarihi | Belge tarihi, vade tarihi, teslim tarihi gibi alanlar saatsiz `DATE` (YYYY-MM-DD) olarak ayrı tutulur. İş tarihi saat dilimine göre kaymaz. |

## Para, miktar ve oran

| Kavram | Saklama | Kural |
|---|---|---|
| Tutar | `INTEGER` minor unit (kuruş) + `currency_code` | Float yasaktır. Hesaplama `Money` value object ile yapılır. |
| Birim fiyat | `INTEGER`, ölçek 4 (1,2345 TRY = 12345) | Birim fiyat satır tutarından daha hassastır; yuvarlama satır toplamında yapılır. |
| Miktar | `INTEGER`, birimin ölçeğine göre (varsayılan 3 ondalık) + `uom_id` | `Quantity` value object; birim çevrimi `base` üzerinden. |
| Oran | `INTEGER`, ölçek 4 (%18,5 = 185000; %20 = 200000) | KDV, iskonto, tevkifat, komisyon oranları. |
| Döviz kuru | `INTEGER`, ölçek 6 + kur tarihi + kur türü | Kur kaynağı `base` döviz kuru tablosudur. |

**Yuvarlama.** Satır tutarı = miktar × birim fiyat × (1 − iskonto), sonuç kuruşa **yarıma yuvarla (half-up)** ile yuvarlanır. KDV satır bazında hesaplanır ve kuruşa yuvarlanır; belge KDV'si satır KDV'lerinin toplamıdır. Bu yöntem e-Fatura UBL-TR satır hesaplarıyla tutarlıdır. Belge toplamında oluşan kuruş farkı ayrı bir "yuvarlama farkı" satırına yazılmaz; satır bazlı hesaplama bunu gereksiz kılar.

**Çok para birimi.** Belge, belge para biriminde tutulur ve her satırda ayrıca şirketin yerel para birimi (TRY) karşılığı saklanır: `amount`, `amount_local`, `rate`. Yerel karşılık belge tarihindeki kurla hesaplanır; kur farkı finans modülünde ödemeyle oluşur (Bölüm 16).

## Durum makineleri

Her belge aggregate'inin açık bir durum makinesi vardır. Durumlar `status` kolonunda İngilizce kısa kodla tutulur, arayüzde Türkçe etiketle gösterilir. Geçişler yalnızca komutlarla olur; `status` alanını doğrudan güncellemek yasaktır. Her modül bölümünde durum makinesi tablosu bulunur.

Ortak durum kodları:

| Kod | Etiket | Anlamı |
|---|---|---|
| `draft` | Taslak | Düzenlenebilir; mali veya stok etkisi yok |
| `pending_approval` | Onay bekliyor | Onay akışında; düzenlenemez |
| `confirmed` | Onaylandı | Geçerli belge; alt belgeler üretilebilir |
| `done` | Tamamlandı | Bütün alt süreçler bitti |
| `cancelled` | İptal | Etkileri ters kayıtla geri alındı; salt okunur |

## Numara serileri

- Belge numarası `core_sequences` ile **onay anında** verilir; taslak belgede numara yoktur, "Taslak" ve belgeyi ayırt eden kısa kod yazar. Teklifte numara taslaktan çıkarken (gönderme, kazanma, siparişe çevirme) verilir. Böylece iptal edilen taslaklar numarada boşluk bırakmaz.
- Seri, şirket + belge türü (+ isteğe bağlı şube/depo) bazındadır. Biçim şablonla tanımlanır: `{önek}-{yyyy}-{sıra:6}`. Yıllık sıfırlama varsayılandır.
- Numara transaction içinde artırılır; transaction geri alınırsa numara da geri alınır.
- e-Fatura ve e-Arşiv numaraları ayrı bir kurala tabidir (GİB biçimi: 3 karakter seri + yıl + 9 hane sıra, toplam 16 karakter). Bunları `edocument` modülü verir (Bölüm 18).

## Silme, iptal ve arşiv

- Taslak kayıt silinebilir. Onaylanmış her belge **silinemez**; iptal edilir. İptal, etkileri ters kayıtla geri alır (ters stok hareketi, ters yevmiye fişi) ve gerekçe ister.
- Ana veri (cari, ürün, depo) hareket görmüşse silinemez; **pasife** alınır. Pasif kayıt yeni belgede seçilemez, eski belgelerde görünür.
- Kişisel veri silme talepleri (KVKK) için ilgili modül anonimleştirme komutu sağlar: kimlik alanları maskelenir, mali kayıt korunur (Mimari Kitapçık 8.9).

## Kilitleme ve dönem kapanışı

- Muhasebe dönemi kapatıldığında (`accounting`) o döneme tarihli mali etkili belge oluşturulamaz, onaylanamaz ve iptal edilemez. Kontrol, belge onay komutunda `accounting` modülünün yayımladığı `IsPeriodOpen` sorgusuyla yapılır; `accounting` kurulu değilse kontrol atlanır.
- Stok dönemi ayrıca kilitlenebilir (maliyet kapanışı, Bölüm 13).

## Özel alanlar

ADR-0010 gereği kurumlar, modüllerin açıkça izin verdiği varlıklara özel alan ekleyebilir. Her modül bölümünde "Özel alan eklenebilen varlıklar" maddesi listeyi verir. Özel alanlar liste kolonunda, kayıt formunda ("Ek bilgiler" bölümü) ve filtrede görünür; raporlara read model üzerinden çıkar. Özel alan iş kuralına (vergi, maliyet, stok) katılamaz.

## Ortak ana veri sözleşmeleri

Aşağıdaki sorgular birçok modül tarafından kullanılır ve sahibi modülün `contracts` klasöründedir:

| Sorgu | Sahibi | Kullanan |
|---|---|---|
| `GetCompany`, `ListCompanies` | base | hepsi |
| `GetCurrencyRate(currency, date, type)` | base | sales, purchase, finance, accounting |
| `ConvertQuantity(qty, fromUom, toUom, productId?)` | base / product | stock, sales, purchase, manufacturing |
| `GetTax(taxId)`, `ResolveTaxes(context)` | base | sales, purchase, finance, pos |
| `GetPartner(partnerId)`, `GetPartnerCredit(partnerId)` | contacts | sales, finance, crm, helpdesk |
| `GetProduct(productId)`, `GetSellable`, `GetPurchasable` | product | sales, purchase, stock, manufacturing |
| `GetAvailability(productId, warehouseId?)` | stock | sales, manufacturing, pos |
| `IsPeriodOpen(date, area)` | accounting | finance, stock |

# Belge akışı, onay ve iptal

## Belge zinciri

Modüller birbirine belge zinciriyle bağlanır. Zincirdeki her belge kaynağını (`source_type`, `source_id`, `source_no`) ve ondan üretilen belgeleri bilir; kayıt ekranının bağlam panelinde "İlgili kayıtlar" bölümünde gösterilir.

| Zincir | Belgeler |
|---|---|
| Satıştan tahsilata | CRM fırsatı → Satış teklifi → Satış siparişi → Sevk emri (stock) → İrsaliye (edocument) → Satış faturası (finance) → e-Fatura/e-Arşiv (edocument) → Tahsilat (finance) → Yevmiye fişleri (accounting) |
| Satın almadan ödemeye | Satın alma talebi → Teklif isteği → Satın alma siparişi → Mal kabul (stock) → Kalite muayenesi (quality) → Alış faturası (finance) → Ödeme (finance) → Yevmiye fişleri |
| Üretim | Satış siparişi veya MRP önerisi → İş emri → Malzeme çekme (stock) → Üretim bildirimi → Mamul girişi (stock) → Maliyet fişi (accounting) |
| İade | Satış iadesi → İade girişi (stock) → İade faturası (finance) → e-Fatura iade tipi (edocument) |

## Kısmi işlem

Sipariş satırları kısmen sevk edilebilir, kısmen faturalanabilir. Her sipariş satırı şu miktarları ayrı tutar ve kimlik bandında gösterir:

- `qty_ordered` sipariş edilen,
- `qty_delivered` sevk edilen (stock olayından),
- `qty_invoiced` faturalanan (finance olayından),
- `qty_returned` iade edilen.

Fatura politikası sipariş bazında seçilir: **sipariş edilen miktar üzerinden** (hizmet, abonelik) veya **sevk edilen miktar üzerinden** (stoklu ürün, varsayılan).

## Onay akışı

Onay motoru `base` modülündedir; her modül onaylanabilir belge türünü kaydeder. Onay kuralı şu koşullara bağlanabilir: belge türü, tutar aralığı, şirket, departman/masraf merkezi, cari risk durumu, iskonto oranı.

| Özellik | Kural |
|---|---|
| Adım türü | Tek kişi, role göre herhangi biri, role göre hepsi, yöneticisi (hr kuruluysa organizasyon şemasından) |
| Sıralama | Adımlar sıralı; aynı adımdaki onaylayıcılar paralel |
| Vekâlet | Kullanıcı tarih aralığı için vekil atayabilir; vekilin onayı etkinlik akışında "vekâleten" yazılır |
| Süre aşımı | Adım için süre tanımlanırsa süre dolunca bir üst adıma yükseltilir ve bildirim gider |
| Kendi belgesi | Belgeyi oluşturan kişi aynı belgeyi onaylayamaz (ayar ile kapatılamaz) |
| Ret | Gerekçe zorunludur; belge `draft` durumuna döner |
| Değişiklik | Onay bekleyen belge düzenlenemez; düzenlemek için geri çekilir ve onay baştan başlar |

Onay olayları: `base.approval-requested.v1`, `base.approval-granted.v1`, `base.approval-rejected.v1`, `base.approval-withdrawn.v1`. Sahip modül `approval-granted` olayını dinleyip belgeyi `confirmed` durumuna geçirir; talep reddedilince ya da geri çekilince belge `draft` durumuna döner.

## İptal ve düzeltme

- İptal, belgenin yarattığı bütün etkileri geri alır. Alt belge varsa (örneğin faturası kesilmiş sipariş) önce alt belge iptal edilmelidir; sistem bunu kullanıcıya hangi belgenin engel olduğunu göstererek söyler.
- e-Fatura GİB'e iletildikten sonra fatura iptali, alıcı tarafın kabul/ret durumuna ve mevzuata göre ya **iade faturası** ya da GİB portalından iptal talebiyle yapılır. Bu kurallar `edocument` bölümündedir.
- Yevmiye fişi değiştirilmez; düzeltme ters fiş + yeni fişle yapılır.

# Vergi ve Türkiye'ye özgü kurallar

## Vergi tanımları

Vergi tanımlarının sahibi `base` modülüdür. Her vergi kaydı şunları taşır:

| Alan | Açıklama |
|---|---|
| `type` | `vat` (KDV), `withholding_vat` (KDV tevkifatı), `special_consumption` (ÖTV), `stamp` (damga), `income_withholding` (stopaj), `communication` (ÖİV), `accommodation` (konaklama) |
| `rate` | Oran (ölçek 4) veya tevkifatta pay/payda (örneğin 5/10) |
| `scope` | `sale`, `purchase`, `both` |
| `gib_code` | GİB vergi kodu listesindeki kod (örnek: KDV 0015, KDV tevkifatı 9015; ÖTV, ÖİV, konaklama ve stopaj kodları aynı listeden yüklenir) |
| `exemption_code` | İstisna veya muafiyet kodu (e-Fatura istisna kodları, örnek 301 mal ihracatı, 351 diğer) |
| `account_ids` | Hesaplanan/indirilecek KDV hesapları (accounting kuruluysa) |
| `valid_from`, `valid_to` | Oranların tarih aralığı; belge tarihine göre doğru oran seçilir |

2026 itibarıyla genel KDV oranları %1, %10 ve %20'dir. Kurulumda bu oranlar ve geçmiş oranlar (%8, %18) tarihleriyle birlikte yüklenir. Oran değiştiğinde yeni kayıt eklenir; eski kayıt değiştirilmez.

## KDV tevkifatı

Kısmi tevkifat oranları (2/10, 3/10, 4/10, 5/10, 7/10, 9/10) ve tam tevkifat (10/10), KDV Genel Uygulama Tebliği'ndeki iş türü kodlarıyla birlikte parametre tablosunda tutulur. Örnek iş türleri: yapım işleri 4/10, etüt-proje-danışmanlık 9/10, makine-teçhizat bakım onarımı 7/10, yemek servisi 5/10, işgücü temini 9/10, temizlik ve bahçe bakımı 9/10, karayolu yük taşımacılığı 2/10, servis taşımacılığı 5/10, ticari reklam 3/10, fason tekstil 7/10, baskı ve basım 7/10. Tevkifat; satıcının ve alıcının statüsüne (belirlenmiş alıcı grupları) ve belge tutarının tebliğdeki sınırı aşıp aşmadığına göre uygulanır. Sonuç satıra yazılır.

Alt sınır yalnızca kısmi tevkifatta geçerlidir (KDV Genel Uygulama Tebliği I/C-2.1.3.4.1): işlemin KDV dahil bedeli sınırı aşmıyorsa tevkifat yapılmaz, aşıyorsa tutarın tamamına uygulanır. 1 Mart 2024'ten beri sınır, o yılın VUK 232 fatura düzenleme haddidir (2024: 6.900, 2025: 9.900, 2026: 12.000 TL; öncesinde 2.000 TL). Sınırlar geçerlilik tarihiyle `base_withholding_limits` tablosunda durur, her yıl **Vergiler · Tevkifat türleri** ekranından eklenir; yılın kaydı yoksa ekran uyarır ve önceki sınır geçerli kalır. Belgede aynı tevkifat kodundaki satırların KDV dahil toplamı (dövizde belge kuruyla TRY) `base.GetWithholdingLimit` ile karşılaştırılır. Alıcı tanımından kendiliğinden gelen kod sınırın altında düşer; elle seçilen veya siparişten gelen kod korunur, elle seçilende fatura taslağı uyarı gösterir.

## Diğer Türkiye kuralları

| Konu | Kural | Sahip modül |
|---|---|---|
| Vergi kimlik | VKN 10 hane, TCKN 11 hane; ikisinin de algoritmik doğrulaması yapılır. Yabancı cari için vergi no serbest. | contacts |
| Vergi dairesi | Liste `base`'de (global); cari kartında zorunlu (VKN'li carilerde) | base, contacts |
| e-Belge mükellefiyeti | Carinin e-Fatura mükellefi olup olmadığı ve posta kutusu etiketi (alias) GİB mükellef listesinden sorgulanır ve önbelleğe alınır | edocument |
| Fatura düzenleme süresi | Mal tesliminden itibaren azami 7 gün (VUK 231/5); süre ayarlanabilir uyarı olarak çalışır | finance |
| İrsaliyeli fatura | Sevk ve fatura aynı belgede (irsaliye yerine geçen fatura) desteklenir | finance, edocument |
| Ba-Bs formları | Belirlenen tutarı aşan cari bazlı mal/hizmet alım-satım bildirim listeleri (sınır parametre) | accounting |
| Çek ve senet | 5941 sayılı Çek Kanunu ve TTK hükümlerine uygun portföy takibi; karekodlu çek bilgileri | finance |
| Tek Düzen Hesap Planı | Kurulumda hesap planı şablonu yüklenir (Bölüm 17) | accounting |
| Yasal defterler | Yevmiye, kebir, envanter; e-Defter (berat) | accounting, edocument |
| Damga vergisi | Sözleşme ve bordroda; oran parametre | base, payroll |
| Dil ve biçim | Türkçe sıralama ve büyük/küçük harf (İ/ı), TR sayı ve tarih biçimi | Core |

## e-Dönüşüm takvimi

e-Fatura, e-Arşiv, e-İrsaliye ve e-Defter zorunlulukları ciro ve sektöre göre yıllık değişir. Kitapçık hazırlanırken geçerli olan durum (örnek, doğrulanmalı): 2026 başından itibaren e-Arşiv uygulaması genelleşmiş, e-Fatura kayıtlı mükelleflerden 2025 cirosu 10 milyon TL ve üzeri olanlar için e-İrsaliye 1 Temmuz 2026'da zorunlu hale gelmiştir; 1 Ocak 2027 itibarıyla tutarından bağımsız bütün faturaların elektronik düzenlenmesi beklenmektedir. Atlas bu sınırları koda yazmaz: şirket kartında hangi e-belgelerin kullanıldığı açıkça işaretlenir (`base` şirket ayarı) ve `edocument` buna göre davranır.

# İzinler ve rol şablonları

## İzin modeli

- İzinler modül manifestinde bildirilir ve `registration/permissions.ts` ile kaydedilir. Kullanıcıya doğrudan izin verilmez; izinler role, roller kullanıcıya atanır.
- Kullanıcının rolü **şirket bazındadır**: aynı kullanıcı A şirketinde satış müdürü, B şirketinde salt okuyucu olabilir.
- Kayıt düzeyinde kısıt politikalarla eklenir (Mimari Kitapçık 8.6): "yalnızca kendi kayıtları", "yalnızca kendi departmanı", "yalnızca belirli depolar". Her modül bölümü desteklediği kayıt kısıtlarını yazar.
- Alan düzeyinde gizleme yalnızca hassas alanlar için tanımlanır: maliyet ve kâr marjı (`product.cost.read`), maaş (`payroll.salary.read`), banka bakiyesi (`finance.bank-balance.read`).

## Rol şablonları

Kurulumda aşağıdaki şablon roller yüklenir. Kurum şablonu kopyalayıp değiştirir; şablonun kendisi güncellemelerle yenilenir.

| Rol | Kapsam |
|---|---|
| Sistem yöneticisi | `base.*.manage`, kullanıcı ve rol yönetimi, modül ayarları. İş verisine erişimi ayrıca verilir. |
| Satış temsilcisi | crm ve sales okuma/oluşturma, kendi kayıtları; cari ve ürün okuma; stok uygunluğu okuma |
| Satış yöneticisi | Satış temsilcisi + onay, iskonto üst sınırı, ekip kayıtları, raporlar |
| Satın alma uzmanı | purchase okuma/oluşturma, tedarikçi kartı güncelleme |
| Depo sorumlusu | stock hareket, sevk, mal kabul, sayım; ürün okuma |
| Finans uzmanı | finance fatura, tahsilat, ödeme, kasa, banka, çek/senet |
| Muhasebeci | accounting fiş, dönem, beyan hazırlığı; finance okuma |
| İK uzmanı | hr personel, izin, zimmet; payroll okuma |
| Bordro uzmanı | payroll tamamı; maaş alanı okuma |
| Üretim planlamacı | manufacturing iş emri, MRP; stock okuma |
| Kalite sorumlusu | quality tamamı; stock karantina |
| Bakım sorumlusu | maintenance tamamı |
| Destek temsilcisi | helpdesk kendi biletleri; cari okuma |
| Proje yöneticisi | project kendi projeleri; zaman onayı |
| Çalışan (self servis) | Kendi izin talebi, kendi zaman kaydı, kendi masrafı, kendi bordro pusulası |
| Denetçi (salt okuma) | Bütün modüllerde `read` ve `report` |

# Raporlama, yazdırma ve veri aktarımı

## Raporlama

- Raporlar yalnızca read model ve yayımlanmış view'lardan okur (ADR-0006); işlem tablosuna doğrudan rapor sorgusu yazılmaz.
- Her modül bölümünde "Raporlar" tablosu, raporun adını, kırılımlarını ve filtrelerini verir.
- Ortak rapor özellikleri: tarih aralığı, şirket, kayıtlı filtre, kolon seçimi, gruplama, ara toplam, Excel (XLSX) ve PDF çıktısı, zamanlanmış e-posta (Aşama 6 sonrası).
- Grafikler ortak grafik bileşeniyle çizilir; rapor sayfasında tablo her zaman grafiğin altında bulunur.

## Yazdırma

- Her belge türü için en az bir yazdırma şablonu vardır (A4, Türkçe). Şablon Edge ile yazılır; şirket logosu, adres, vergi dairesi ve numarası, MERSİS numarası şirket kartından gelir.
- e-Fatura ve e-Arşiv görüntüsü GİB XSLT şablonuyla üretilir (`edocument`); finans modülünün yazdırma şablonu kağıt fatura ve proforma içindir.
- Yazdırma bir olaydır; etkinlik akışına "Yazdırıldı" düşer.

## İçe ve dışa aktarma

- Ana veriler (cari, ürün, fiyat listesi, açılış stoku, açılış bakiyeleri, hesap planı, personel) Excel/CSV şablonuyla içe aktarılır.
- İçe aktarma kuyrukta çalışır; önce doğrulama yapılır ve satır bazlı hata raporu (satır no, alan, hata) indirilebilir. Hatalı satır varsa kullanıcı "yalnızca geçerli satırları al" veya "hepsini iptal et" seçer.
- Dışa aktarma listedeki filtre ve kolonlarla aynı veriyi verir; izin `<modül>.<kaynak>.export` gerektirir ve audit'e yazılır.

## Geçiş (eski sistemden veri aktarımı)

Her Katman 1 modülü açılış verisi için bir geçiş sihirbazı sağlar: açılış stoku (stock), açık cari bakiyeleri (finance), açık çek/senetler (finance), açılış fişi (accounting), açık siparişler (sales, purchase). Açılış verisi tek bir "açılış" tarihine yazılır ve sonradan değiştirilemez.
