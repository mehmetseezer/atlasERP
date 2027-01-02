# logistics · Nakliye

## Amaç ve kapsam

Yük taşıyan firmanın işini talepten faturaya kadar izler: müşterinin yükü kendi araçla ya da piyasadan bulunan araçla taşınır, hangi aracın ne kazandırdığı ve hangi belgenin süresinin dolduğu görünür. Kapsam:

- Taşıma işi: müşteri, yükleme ve teslim yeri, ara duraklar, yük, istenen kasa, müşteriye satış fiyatı.
- Araç atama: filodaki araç, piyasadan araç ya da hazırlanan bir sefere ekleme (parsiyel).
- Nakliyeciler, dış araçlar (öz mal, şirket aracı, kiralık) ve dış şoförler.
- Nakliyeci teklifleri: bir iş için birden çok fiyat, kabul edilen teklif araca dönüşür.
- Belgeler: şirketin, kendi araç ve sürücülerin, nakliyecinin, dış aracın ve şoförün süreli belgeleri; dosyası Ekler panelindedir.
- Sefer kârı: satış, nakliyeciyle anlaşılan, giderler ve kâr; parsiyelde maliyet işlere bölünür.
- Rota: seferdeki bütün işlerin yükleme, durak ve teslim noktaları sırayla; Google Haritalar'da açılır.
- Şoför bağlantısı: oturum açmadan araç bilgisini, yola çıkışı, teslimi ve sorunu bildirme.
- Müşteri faturası ve nakliyeci faturası taslakları.
- Ayaklar: bir iş birden çok araçla taşınabilir; depoya çekip sonra sevk, yolda araç değiştirme, yükü iki araca bölme, dönüş yükü (ADR-0076).
- Nokta nokta teslim: her durağın tam, eksik, hasarlı ya da kabul edilmeyen sonucu.
- Ek ücretler: bekleme, hamaliye, uğrama, depoda bekleme ve iptal ücreti; müşteriye ayrı, nakliyeciye ayrı (ADR-0077).
- Toplu fatura: aynı müşterinin işleri tek taslakta.
- Avans: şoföre ve nakliyeciye; parayı finans öder.
- Hat fiyatları, düzenli işler ve imzalı irsaliye takibi (ADR-0078).
- Saha işleri (ADR-0080): müşteri takip sayfası, şoförün paylaştığı konum, taşıma talimatı ve teslim tutanağı, hasar kaydı, nakliyeci karnesi, tehlikeli madde.
- Kendi depomuz: depoya giren ya da depodan çıkan yük için stokta mal kabul ya da sevk emri (ADR-0074).

## Kapsam dışı

- Yurt dışı taşıma (TIR karnesi, CMR, gümrük).
- Ayağa bölünmeden, doğrudan depomuzda uzun süre duran malın depolama ücreti.
- Nakliyecinin alış tarifesi; müşteriye iş açılmadan fiyat teklifi.
- U-ETDS servisine ve e-İrsaliyeye gönderim: firmanın kendi hesabını ister. Basılan belgeler taşıma irsaliyesinin yerine geçmez.
- Araç takip cihazından canlı konum, mesafe hesabı ve en kısa yola göre durak sıralama.

## Bağımlılıklar

Zorunlu: `base`, `contacts`, `finance`, `fleet`. İsteğe bağlı: `stock`. Komut verdiği: `finance` (`CreateInvoiceDraft`, `CreateVendorBillDraft`), `stock` (`CreateReceiptOrder`, `CreateDeliveryOrder`, `RescheduleTransferBySource`, `CancelTransferBySource`). Dinlediği olaylar: `finance.invoice-posted.v1`, `finance.invoice-cancelled.v1`, `finance.invoice-draft-deleted.v1` (ADR-0075).

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| `logistics_orders` | Taşıma işi (TI-) | müşteri, yükleme ve teslim, duraklar (`stops`), yük, satış tutarı, sefer, maliyet payı, kâr, fatura, kasa (`box`), ana iş (`parent_id`), ayak türü (`leg_kind`), teslim sonucu, depo yönü (`depot`), depo, malın sahibi, mallar (`goods`), depo kaydı |
| `logistics_rates` | Hat fiyatları | müşteri, nereden, nereye, araç, temel (`trip`, `ton`, `pallet`), fiyat, geçerlilik |
| `logistics_schedules` | Düzenli işler | örnek iş, haftanın günleri, kaç gün önceden, aralık, açılan son gün |
| `logistics_trip_advances` | Sefer avansları | sefer, kime (`driver`, `carrier`), gün, tutar, finanstaki ödeme |
| `logistics_trip_bills` | Seferin nakliyeci faturaları | sefer, fatura, tür (alış, iade), durum, numara, sefere düşen tutar, elle bağlandı mı |
| `logistics_trips`, `logistics_trip_lines` | Sefer (SF-) ve giderleri | araç kaynağı (`own`, `carrier`), araç, şoför, nakliyeci, anlaşılan tutar, satış, maliyet, kâr, nakliyeci faturası |
| `logistics_carriers` | Nakliyeci | cari, türü (firma ya da kendi aracıyla çalışan şoför), yetki belgesi türü |
| `logistics_carrier_vehicles` | Dış araç | plaka, kimin malı olduğu, kasa, dorse |
| `logistics_carrier_drivers` | Dış şoför | ad, telefon, TCKN (maskeli), ehliyet sınıfı |
| `logistics_offers` | Nakliyeci teklifi (NT-) | iş, nakliyeci, fiyat, plaka |
| `logistics_claims` | Hasar kaydı (HK-) | iş, ne oldu, istenen, ödenecek ve karşılanacak tutar, karşılayan, yansıtma faturası |
| `logistics_documents` | Belge (BL-) | sahibi, türü, geçerlilik, sorumlu |

## Durum makinesi

- Taşıma işi: araç bekliyor → araç atandı → yolda → teslim edildi → faturalandı; araç bekleyen ve atanan iş iptal edilebilir.
- Sefer: hazırlanıyor → yolda → tamamlandı; iptal.
- Hasar kaydı: inceleniyor → kabul edildi → kapandı; reddedildi.
- Teklif: açık → kabul edildi ya da uygun değil. Belge: geçerli → yenilendi.

## İş kuralları

1. Sefer birden çok iş taşıyabilir. Maliyet (anlaşılan tutar ve giderler) işlere satış tutarı oranında bölünür; hiçbirinin fiyatı yoksa eşit bölünür. Seferde fiyatsız iş ya da ayak varsa ve bütün ağırlıklar yazılıysa ağırlığa göre bölünür. Kuruş farkı kaybolmaz.
2. Süresi dolmuş belgeyle sefer yola çıkamaz ve yük yüklenemez; ayarla kapatılabilir. Eksik bilgi yalnızca gösterilir, işi durdurmaz. Plaka isteğe bağlıdır.
3. Kendi aracın muayenesi ve trafik sigortası `fleet` yasal takibinden okunur; buraya ikinci kez girilmez.
4. C1 ve K2 belgesi yalnızca kendi yükünü taşımaya yeter; bu nakliyeciye iş verilemez.
5. Bir plaka tek nakliyecinindir. Atamada yazılan plaka kayıtlı değilse nakliyecinin aracı olarak açılır.
6. Kabul edilen teklif seferi açar ve işin öbür tekliflerini kapatır.
7. Son iş teslim edilince sefer tamamlanır ve şoför bağlantısı kapanır.
8. Yenisi girilen belge "yenilendi" olur, eskisi için uyarı gitmez. Sözleşme ve "diğer" türünde birden çok belge geçerli kalabilir.
9. Nakliyeci faturası açıkken seferin nakliyecisi ve tutarı değişmez.
10. Nakliyeci faturasına ve ayarla satış faturasına, KDV dahil tutar yılın sınırını aşıyorsa tevkifat kodu yazılır. Nakliyeciye devredilen taşımanın satış faturasına yazılmaz. Taslağı finans kontrol eder.
11. Bir işin durakları yazıldığı sırada kalır. Seferde birden çok iş varsa günü önce olan nokta, aynı gün yükleme, sonra saati önce olan gelir. Harita bağlantısı en çok 5 noktayı taşır; uzun rota bölümlere ayrılır. Ayarlara Google Haritalar anahtarı girilirse rota sefer ekranında haritada çizilir (en çok 22 nokta) ve adresler sefer açıldığında Google'a gider; anahtar yoksa yalnızca bağlantıya basılınca gider. Şoför sayfasında gömülü harita yoktur.
12. Nakliyeci faturası kesinleşince numarası ve KDV hariç tutarı sefere yazılır; maliyet ve kâr anlaşılan tutardan değil faturadan hesaplanır. Fark varsa seferin sorumlusuna bildirilir. İade faturası tutarı düşürür, iptal edilen ya da silinen fatura seferi yeniden faturasız yapar.
13. Nakliyecinin kestiği fatura (elle girilen ya da e-Faturadan gelen, TL) sefer ekranından bağlanır. Bir fatura birkaç seferi kapsayabilir; seferlere bölünen tutarların toplamı faturayı aşamaz. Seferin aynı anda tek alış faturası olur.
14. Müşteri faturası silinir ya da iptal edilirse iş "teslim edildi" durumuna döner ve yeniden faturalanır.
15. Finansın fatura ekranında faturanın hangi sefere ya da işe ait olduğu görünür (`logistics.trip.read`). Nakliyeci faturası muhasebede 740 hesabına yazılır; şirket hesabı eşleme kuralından değiştirebilir.
16. Yükü depomuza giren ya da depomuzdan çıkan işe araç atanınca stokta emir açılır; plaka, şoför, gün ve mallar değiştikçe emir de değişir. İş araçtan çıkarılınca ya da sefer iptal edilince emir iptal olur. Miktarı depo kendi ekranında onaylar; onayladıktan sonra iş araçtan çıkarılamaz ve malları değişmez, önce depodan iade alınır. Depo onayı seferin yola çıkmasını ya da teslimini bekletmez. Bir işin tek depo yönü vardır.
17. İş ayaklara bölününce araç, yola çıkış ve teslim ayağın kendi kaydından yürür. Ana iş müşteriyi, satışı ve faturayı taşır; durumu, maliyeti ve kârı ayaklardan toplanır. Ayağın numarası ana işin numarasına eklenir (`/1`, `/2`).
18. Satış tutarı teslimat ayaklarına ağırlık, yoksa palet, o da yoksa eşit dağılır. Depoya çekme ve dönüş ayağı satış almaz, yalnızca maliyettir. Listede, müşteri kârlılığında ve faturalanacaklarda iş bir kez görünür.
19. Yoldaki iş aktarılınca yapılmış duraklar ilk araçta kalır, yapılmamışlar yeni araca geçer. Araç verilmiş ayak varken ayaklar kaldırılamaz ve iş iptal edilemez.
20. Yoldaki işin her durağı ayrı tamamlanır. Eksik, hasarlı ya da kabul edilmeyen teslimde açıklama zorunludur; işin sorumlusuna bildirilir ve çalışma alanında "Sorunlu teslimler" altında görünür. Tamamlanan durak silinmez ve yeri değişmez.
21. Yoldaki sefere iş eklenebilir (dönüş yükü gibi). Şoför yeni yükü aldığını bağlantısından bildirir.
22. Ek ücret ana işe ya da tek parça işe yazılır, işin gelirine eklenir ve faturada ayrı satır olur. Faturası açılan işte değişmez. İptal edilen işin yalnızca ek ücreti faturalanır; iş iptal kalır.
23. Sefer giderinde ödeyen seçilir: şirket, şoförün avansı ya da nakliyecinin faturası. Nakliyecinin faturasında seçilen gider taslağa ayrı satır olarak eklenir, fark hesabında anlaşılan tutara katılır.
24. Depoda bekleme ücreti: depoya giriş ayağının teslimi ile çıkış ayağının yola çıkışı arasındaki günden ücretsiz gün düşülür, palet sayısı ve ayarlardaki günlük fiyatla çarpılır. Yük hâlâ depodaysa bugüne kadar hesaplanır; yeniden hesaplanınca eski satırın yerine geçer.
25. Toplu faturada yalnızca aynı müşterinin teslim edilmiş işleri olur. Fatura hizmetin bitişinden sonra en geç 7 gün içinde düzenlenir (VUK 231/5); süresi geçen iş ekranda işaretlenir. Depoda bekleme ve iptal ücretine tevkifat yazılmaz; taslağı finans kontrol eder.
26. Nakliyeciye avans finansta avans ödemesi taslağı, şoföre avans ödeme talebi açar. Ödenmemiş avans geri çekilebilir; avansı olan sefer iptal edilemez ve silinemez. Şoförün avanstan harcadığı düşülünce kalan seferde görünür.
27. Satışı hiç yazılmamış işe müşterinin hat fiyatı yazılır. İşin yeri fiyatın yerini kapsamalıdır ("Kocaeli" fiyatı "Gebze, Kocaeli" işine uyar). Önce yeri en ayrıntılı, sonra aracı belirtilmiş, sonra en yeni başlayan fiyat seçilir. Ton ve palet fiyatında ağırlık ya da palet yoksa tutar yazılmaz. Elle yazılan tutar değişmez.
28. Düzenli iş, günü gelen işleri örnek işten açar: her gün 05.00'te (`ATLAS_LOGISTICS_SCHEDULES_CRON`) ve kaydedilince. Açılan gün yeniden açılmaz; iş silinse de. Fiyat hat fiyatından, yoksa örnek işten gelir. Müşteri referansı, ek ücretler ve ayaklar taşınmaz. Resmî tatil atlanmaz.
29. İmzalı irsaliyenin döndüğü gün ana işe ya da tek parça işe yazılır. Ayar açıksa irsaliyesi dönmeyen iş faturalanmaz; varsayılan kapalıdır, çünkü fatura süresi yedi gündür.
30. Seferin yükü aracın kapasitesini aşarsa, araç ya da şoför aynı günlerde başka seferdeyse uyarı verilir; iş durmaz. Kapasite kendi araçta filodan (`capacityKg`), dış araçta kendi kaydından okunur; yazılmamışsa denetlenmez. Teslim günü gelen yük o gün yerini yeni yüke bırakmış sayılır.
31. UN numarası yazılan yük tehlikeli maddedir: şoförün SRC5 belgesi, aracın uygunluk belgesi ve sorumluluk sigortası aranır. Yola çıkan seferde U-ETDS bildirim numarası beklenir (hareketten sonra en geç 6 saat); numara elle yazılır.
32. Müşteri takip sayfası işin sahibi olduğu sürece açılıp kapatılır; iptalde ve teslimden 30 gün sonra 404 döner. Plaka ve konum yalnızca yük araçtayken, konum yalnızca tek araç varken görünür. Dönüş ayağı gösterilmez.
33. Şoför konumunu kendisi gönderir; yalnızca son konum saklanır, sefer tamamlanınca silinir.
34. Kabul edilen hasarda zarar, ödenecek tutardan karşılanacak tutar düşülerek işin ekranında ayrı yazılır; seferin ve işin kârını değiştirmez. Karşılayan nakliyeciyse KDV'siz satış faturası taslağı açılır; nakliyecinin carisinde müşteri rolü gerekir. İşi birden çok nakliyeci taşıdıysa hasar ayağa yazılır.
35. Karnede zamanında teslim oranı, teslim günü yazılmış işlerden hesaplanır; reddedilen hasar sayılmaz.

## Müşteri takip sayfası

`/logistics/track/<anahtar>` oturumsuz açılır. İş numarası, müşterinin referansı, yük, durum, güzergâhın tamamlanan noktaları, teslim alan, plaka ve paylaşılmışsa son konum görünür. Tutar, nakliyeci, şoför ve başka müşterinin işi yoktur.

## Şoför bağlantısı

`/logistics/driver/<anahtar>` oturumsuz açılır (ADR-0042). Sayfada fiyat ve müşterinin adı yoktur. Nakliyeci plakayı, şoförü ve TCKN'yi yazar; şoför yola çıkışı, yolda aldığı yükü, her durağı ve teslimi sonucuyla, bir de sorunu bildirir, isterse o anki konumunu gönderir; sorumlulara bildirim gider. Dışarıya açık sayfaya dosya yüklenemez; teslim evrakının fotoğrafını kullanıcı Ekler panelinden ekler.

## Ekranlar ve menü

| Menü grubu | Sayfa |
|---|---|
| (yok) | Nakliye çalışma alanı |
| Taşıma | Taşıma işleri (liste, pano, yükleme takvimi, faturalanacak işler), düzenli işler, hat fiyatları, Seferler (liste, takvim), Sefer kârlılığı, Müşteri kârlılığı, Hasar ve eksik mal, Hasar raporu |
| Nakliyeciler | Nakliyeciler, Dış araçlar, Dış şoförler, Nakliyeci teklifleri, Nakliyeci karnesi |
| Belgeler | Belgeler, Belge takvimi |

## Bildirimler

Belgenin bitmesine 30, 15 ve 3 gün kala, bittikten 1 ve 7 gün sonra sorumlusuna. Şoför bağlantısından gelen her bildirim seferin ve işlerin sorumlularına. Nakliyeci faturası anlaşılandan farklı kesinleşirse seferin, müşteri faturası kaldırılırsa işin sorumlusuna. Eksik, hasarlı ya da kabul edilmeyen teslimde işin sorumlusuna.

## Ayarlar

İmzalı irsaliye şartı, paletin günlük depo ücreti ve ücretsiz gün, süresi dolmuş belgenin seferi durdurması, taşıma KDV oranı, tevkifat kodu (624), satış ve alış faturasında tevkifat, taşıma talimatının altına basılan şartlar, Google Haritalar anahtarı (Maps Embed API).

## Kabul kriterleri

`apps/server/tests/logistics.e2e.test.ts`: kendi araçla talepten faturaya, piyasadan araçta kâr ve parsiyel bölüşüm, belge denetimi, şoför bağlantısı, teklif, nakliyeci faturasının sefere dönüşü, gelen faturanın seferlere bölünmesi ve hatırlatmalar. `apps/server/tests/logistics-depot.e2e.test.ts`: depoya giriş ve çıkış, emrin işi izlemesi, iptal, kendi malımız ve izinler. `apps/server/tests/logistics-legs.e2e.test.ts`: depoya çekip sevk, yolda aktarma, iki araca bölme, dönüş, nokta nokta teslim ve yoldaki araca yük ekleme. `apps/server/tests/logistics-money.e2e.test.ts`: ek ücretler, depoda bekleme, toplu fatura, iptal ücreti ve avanslar. `apps/server/tests/logistics-recurring.e2e.test.ts`: hat fiyatı, düzenli işler, irsaliye şartı. `apps/server/tests/logistics-field-work.e2e.test.ts`: takip sayfası ve konum, PDF belgeler, kapasite ve çakışma, tehlikeli madde, hasar ve karne.
