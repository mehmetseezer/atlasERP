# Mimari Karar Kayıtları (ADR)

Kaynak liste: Mimari Kitapçığı v2.1, Bölüm 13.1. Her karar `NNNN-kisa-baslik.md` olarak
bu klasöre yazılır; yeni ADR için `template.md` kopyalanır.

| ADR | Konu | Durum |
| --- | --- | --- |
| [0001](0001-teknoloji-yigini.md) | Teknoloji yığını | Kabul edildi |
| [0002](0002-tenancy.md) | Tenancy | Kabul edildi |
| [0003](0003-transaction-unit-of-work.md) | Transaction / UoW | Kabul edildi |
| [0004](0004-kuyruk-outbox.md) | Kuyruk / outbox | Kabul edildi |
| [0005](0005-modul-yasam-dongusu-ve-migration.md) | Modül yaşam döngüsü ve migration | Kabul edildi |
| [0006](0006-raporlama.md) | Raporlama | Kabul edildi |
| [0007](0007-sqlite-postgresql-gecisi.md) | SQLite → PostgreSQL geçişi | Kabul edildi |
| [0008](0008-guvenlik-protokolu-ve-kimlik.md) | Güvenlik protokolü ve kimlik sahipliği | Kabul edildi |
| [0009](0009-gelistirici-araci-atlas-cli.md) | Geliştirici aracı (atlas CLI) | Kabul edildi |
| [0010](0010-custom-field-modeli.md) | Custom field modeli | Kabul edildi |
| [0011](0011-arayuz-teknolojisi.md) | Arayüz teknolojisi | Kabul edildi |
| [0012](0012-ucuncu-taraf-modul-izolasyonu.md) | Üçüncü taraf modül izolasyonu | Açık — kapsam dışı (v1) |
| [0013](0013-dagitim-modeli.md) | Dağıtım modeli: müşteri başına ayrı kurulum | Kabul edildi |
| [0014](0014-tasarlanan-sayfalarin-saklanmasi.md) | Tasarlanan sayfaların saklanması | Kabul edildi |
| [0015](0015-uygulama-katmaninda-sdk.md) | Uygulama katmanında SDK ve kapsamlı tablo erişimi | Öneri |
| [0016](0016-sayfa-ogelerinin-css-ve-js-kodu.md) | Sayfa öğelerinin CSS ve JS kodu | Kabul edildi |
| [0017](0017-kimlik-ve-banka-bilgilerinin-sifrelenmesi.md) | Kimlik ve banka bilgilerinin şifrelenmesi | Öneri |
| [0018](0018-planlama-tahtasi.md) | Planlama tahtası: hesaplanan çizelge | Öneri |
| [0019](0019-atolye-ekrani-operator.md) | Atölye ekranında operatör kimliği | Öneri |
| [0020](0020-fason-uretim.md) | Fason üretim ve hizmet siparişi | Öneri |
| [0021](0021-cek-ve-senet-bordro-modeli.md) | Çek ve senet bordro modeli | Öneri |
| [0023](0023-builder-erisim-kurallari-ve-toplu-islem.md) | Builder'da ekip görünürlüğü, izne bağlı alan ve toplu işlem | Öneri |
| [0024](0024-kayda-bagli-yazisma.md) | Kayda bağlı yazışma platform servisidir | Öneri |
| [0025](0025-ekipman-durusu-ve-is-merkezi.md) | Ekipman duruşu ve iş merkeziyle eşleme | Öneri |
| [0026](0026-bakim-planinin-hedefi.md) | Bakım planının hedefi ve iş emri açması | Öneri |
| [0027](0027-bakim-parcasinin-stoktan-cikisi.md) | Bakım parçasının stoktan çıkışı | Öneri |
| [0028](0028-kalite-karari-ve-karantina.md) | Kalite kararı ve karantina hareketi | Öneri |
| [0029](0029-muayenenin-kontrol-plani.md) | Muayenenin kontrol planı ve örnekleme | Öneri |
| [0030](0030-bordro-hesabi-ve-mevzuat-parametreleri.md) | Bordro hesabı, mevzuat parametreleri ve ödeme talebi | Öneri |
| [0031](0031-filo-surucusu-ve-km-zinciri.md) | Filo sürücüsü, km zinciri ve fatura | Öneri |
| [0032](0032-bordro-muhasebe-fisi.md) | Bordro muhasebe fişi | Öneri |
| [0033](0033-perakende-satis-ve-yazar-kasa.md) | Perakende satış, yazar kasa ve çevrim dışı satış | Öneri |
| [0034](0034-stok-sabit-kiymet-ve-cikis-fisleri.md) | Stok, sabit kıymet ve çıkış hesabı muhasebe fişleri | Öneri |
| [0035](0035-ana-sayfa-bilesenleri.md) | Ana sayfa bileşenleri ve kişisel düzen | Öneri |
| [0036](0036-kullanici-bazli-yetki-ve-modul-acma.md) | Kullanıcı bazlı yetki, yetki dağıtma ve modül açıp kapatma | Öneri |
| [0037](0037-builder-kayit-tasarimi.md) | Builder'da kayıt tasarımı ve birlikte benzersiz alanlar | Öneri |
| [0038](0038-mali-tablolar-ve-yil-sonu-kapanisi.md) | Bilanço, gelir tablosu ve yıl sonu kapanışı | Öneri |
| [0039](0039-moduller-arasi-iade-odeme-ve-gider-baglari.md) | Modüller arası iade, ödeme ve gider bağları | Öneri |
| [0040](0040-grafik-motoru.md) | Grafik motoru ve ortak grafik bileşeni | Öneri |
| [0041](0041-belge-pdf-servisi.md) | Belge PDF'i ve ekli gönderim platform servisidir | Öneri |
| [0042](0042-disariya-acik-baglantilar.md) | Dışarıya açık bağlantılar | Öneri |
| [0043](0043-adimli-depo-akisi.md) | Adımlı depo akışı ve stok dönem kilidi | Öneri |
| [0044](0044-gelen-e-belge-ve-e-irsaliye.md) | Gelen e-belge kutusu ve e-İrsaliye | Öneri |
| [0045](0045-kur-farki-banka-eslestirme-ve-odeme-onerisi.md) | Kur farkı, banka eşleştirme, ödeme önerisi ve mutabakat | Öneri |
| [0046](0046-kdv-hazirlik-ve-dagitim.md) | KDV hazırlık, dağıtım şablonları ve masraf merkezi raporu | Öneri |
| [0047](0047-ik-proje-destek-baglari.md) | İnsan kaynakları, proje ve destek modüllerinin isteğe bağlı bağları | Öneri |
| [0050](0050-oee-ve-surec-yeterliligi.md) | OEE ve süreç yeterliliği raporları | Öneri |
| [0051](0051-ithalat-dosyasi-ve-masraf-dagitimi.md) | İthalat dosyası ve alış masrafının maliyete dağıtılması | Öneri |
| [0052](0052-fark-bordrosu-ve-kidem-karsiligi.md) | Fark bordrosu ve kıdem tazminatı karşılığı | Öneri |
| [0053](0053-sabit-kiymet-olaylari-ve-sayim.md) | Sabit kıymette değer artışı, yeniden değerleme, transfer ve sayım | Öneri |
| [0054](0054-modul-dosyalari-ve-formullu-fiyat.md) | Modülün kendi dosyaları ve formüllü fiyat | Öneri |
| [0055](0055-tam-yedek.md) | Zamanlanmış tam yedek | Öneri |
| [0056](0056-web-surecini-bekletmeyen-isler.md) | Web sürecini bekletmeyen sorgu ve arka plan işleri | Öneri |
| [0057](0057-kullanicinin-kendi-parolasi.md) | Kullanıcının kendi parolası | Öneri |
| [0058](0058-alanlar-arasi-kurallar.md) | Alanlar arası kurallar tanımda | Öneri |
| [0059](0059-hazir-programlar.md) | Hazır programlar ve tek adımda program üretme | Öneri |
| [0060](0060-sorgu-tasarimcisi.md) | Sorgu tasarımcısı: tablolar okunan kayıtlar üzerinde birleştirilir | Öneri |
| [0061](0061-canli-yenileme.md) | Turbo: yerinde yenileme, paylaşılan bağlantı ve formlar | Öneri |
| [0062](0062-sayfa-tanitim-turu.md) | Sayfa tanıtım turu: ortak parçalar, modül metinleri, kullanıcının gördükleri | Öneri |
| [0063](0063-olusturucu-plani-is-parcaciginda.md) | Modül Oluşturucu planı ayrı iş parçacığında kurar | Öneri |
| [0064](0064-dil-destegi.md) | Dil desteği: kaynak metin anahtardır, çeviriler modülün yanında durur | Öneri |
| [0065](0065-kisisel-ayarlar.md) | Kişisel ayarlar: tercih hesapta durur, sayı ve tarih gösterilirken biçimlenir | Öneri |
| [0066](0066-dosya-ve-resim-yukleme.md) | Dosya ve resim yükleme: ortak alan, işlenen resim, profil resmi | Öneri |
| [0067](0067-e-belge-is-akisi.md) | e-Belge iş akışı: yapılacaklar listesi, ret kararı, tek adımda kabul ve kayıt | Öneri |
| [0068](0068-proje-sayfasi-isin-merkezi.md) | Proje sayfası işin merkezidir: sekmeler, sıradaki iş, sağlık, kapanış | Öneri |
| [0069](0069-demo-verisi.md) | Demo verisi: ayrı veritabanı, gerçek komutlarla oynanan senaryolar | Öneri |
| [0070](0070-satis-isin-takibi.md) | Satış belgesi sıradaki işi söyler; onaya gönderme, teslim sözü ve teklif takibi | Öneri |
| [0071](0071-defter-alt-kayitlarla-tutar.md) | Defter alt kayıtlarla tutar: ödemenin karşılığı, avans, mal maliyeti fatura tutarı | Öneri |
| [0072](0072-satin-alma-isin-takibi.md) | Satın alma siparişi sıradaki işi söyler; satın alınacaklar listesi, tedarikçi teyidi, kalem bazında kazanan | Öneri |
| [0073](0073-nakliye-modulu.md) | Nakliye ayrı modüldür; iş ile sefer ayrı kayıt, dış araç ve belge denetimi, şoför bağlantısı | Öneri |
| [0074](0074-stokta-mal-sahibi.md) | Stok malın sahibini bilir; carinin malı değere ve satılabilir miktara girmez, nakliye depodan kayıt ister | Öneri |
| [0075](0075-nakliyeci-faturasi.md) | Nakliyeci faturası sefere eşleşir; siparişsiz alım satın alma raporunda, navlun 740 hesabında görünür | Öneri |
| [0076](0076-tasima-ayaklari.md) | Birden çok araçla taşınan iş ayaklara bölünür; her ayak aynı tabloda alt iştir | Öneri |
| [0077](0077-nakliye-ek-ucretler.md) | Ek ücretler işte, avans finansta tutulur; aynı müşterinin işleri tek faturada toplanır | Öneri |
| [0078](0078-nakliye-tekrar-eden-is.md) | Hat fiyatı işe yazılır, düzenli iş örnek işten açılır, irsaliye şartı ayardır | Öneri |
| [0079](0079-depo-isi-ve-yoldaki-mal.md) | Depolar arası mal yoldayken yolda görünür; fire fişi onayla düşer, emir ve çalışma alanı sıradaki işi söyler | Öneri |
| [0080](0080-nakliye-saha-isleri.md) | Müşteri takip sayfası, şoförün paylaştığı konum, basılı belgeler, hasar kaydı ve tehlikeli madde | Öneri |
| [0081](0081-finans-gunun-isi.md) | Finans günün işini söyler; tahsilat takibi, ödenecekler, ödemesi durdurulan fatura, düzenli ödemeler | Öneri |
| [0082](0082-muhasebe-ayin-isi.md) | Muhasebe ayın işini söyler; ay kapanışı, defter mutabakatı, vergi takvimi, açılış aktarma | Öneri |
| [0083](0083-ik-gunun-isi.md) | İnsan kaynakları günün işini söyler; SGK bildirimleri, işe alış, çıkış planı, personel aktarma ve toplu izin | Öneri |
| [0084](0084-crm-gunun-isi.md) | CRM kimi aramak gerektiğini söyler; takip listesi, görüşme kaydı, adaydan teklife geçiş, aday aktarma; potansiyel müşteride vergi bilgisi sipariş onayına kadar boş kalabilir | Öneri |
| [0085](0085-bordro-ayin-isi.md) | Bordro ayın işini söyler; ay girişleri, sürekli ödemeler, geçen ayla karşılaştırma, toplu zam, kesinti ödemeleri ve pusula dağıtımı | Öneri |
| [0086](0086-atlas-imzasi.md) | Atlas imzası: kesik köşe, koyu Atlas mavisi, Archivo; yerleşim aynı kalır | Kabul edildi |

Durum değerleri: **Öneri** → **Kabul edildi** / **Reddedildi** → (gerekirse) **Yerine geçildi (ADR-XXXX)**.
