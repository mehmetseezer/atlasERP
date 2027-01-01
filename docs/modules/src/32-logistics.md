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
- Kendi depomuz: depoya giren ya da depodan çıkan yük için stokta mal kabul ya da sevk emri (ADR-0074).

## Kapsam dışı

- Yurt dışı taşıma (TIR karnesi, CMR, gümrük).
- Depolama ücreti: sonraki dilim.
- Hat ve müşteri bazında fiyat tarifesi, U-ETDS bildirimi, müşteriye açık takip bağlantısı: sonraki dilim.
- Aracın canlı konumu (GPS), mesafe hesabı ve en kısa yola göre durak sıralama.

## Bağımlılıklar

Zorunlu: `base`, `contacts`, `finance`, `fleet`. İsteğe bağlı: `stock`. Komut verdiği: `finance` (`CreateInvoiceDraft`, `CreateVendorBillDraft`), `stock` (`CreateReceiptOrder`, `CreateDeliveryOrder`, `RescheduleTransferBySource`, `CancelTransferBySource`). Dinlediği olaylar: `finance.invoice-posted.v1`, `finance.invoice-cancelled.v1`, `finance.invoice-draft-deleted.v1` (ADR-0075).

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| `logistics_orders` | Taşıma işi (TI-) | müşteri, yükleme ve teslim, duraklar (`stops`), yük, satış tutarı, sefer, maliyet payı, kâr, fatura, depo yönü (`depot`), depo, malın sahibi, mallar (`goods`), depo kaydı |
| `logistics_trip_bills` | Seferin nakliyeci faturaları | sefer, fatura, tür (alış, iade), durum, numara, sefere düşen tutar, elle bağlandı mı |
| `logistics_trips`, `logistics_trip_lines` | Sefer (SF-) ve giderleri | araç kaynağı (`own`, `carrier`), araç, şoför, nakliyeci, anlaşılan tutar, satış, maliyet, kâr, nakliyeci faturası |
| `logistics_carriers` | Nakliyeci | cari, türü (firma ya da kendi aracıyla çalışan şoför), yetki belgesi türü |
| `logistics_carrier_vehicles` | Dış araç | plaka, kimin malı olduğu, kasa, dorse |
| `logistics_carrier_drivers` | Dış şoför | ad, telefon, TCKN (maskeli), ehliyet sınıfı |
| `logistics_offers` | Nakliyeci teklifi (NT-) | iş, nakliyeci, fiyat, plaka |
| `logistics_documents` | Belge (BL-) | sahibi, türü, geçerlilik, sorumlu |

## Durum makinesi

- Taşıma işi: araç bekliyor → araç atandı → yolda → teslim edildi → faturalandı; araç bekleyen ve atanan iş iptal edilebilir.
- Sefer: hazırlanıyor → yolda → tamamlandı; iptal.
- Teklif: açık → kabul edildi ya da uygun değil. Belge: geçerli → yenilendi.

## İş kuralları

1. Sefer birden çok iş taşıyabilir. Maliyet (anlaşılan tutar ve giderler) işlere satış tutarı oranında bölünür; hiçbirinin fiyatı yoksa eşit bölünür. Kuruş farkı kaybolmaz.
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

## Şoför bağlantısı

`/logistics/driver/<anahtar>` oturumsuz açılır (ADR-0042). Sayfada fiyat ve müşterinin adı yoktur. Nakliyeci plakayı, şoförü ve TCKN'yi yazar; şoför yola çıkışı, teslimi ve sorunu bildirir; sorumlulara bildirim gider. Dışarıya açık sayfaya dosya yüklenemez; teslim evrakının fotoğrafını kullanıcı Ekler panelinden ekler.

## Ekranlar ve menü

| Menü grubu | Sayfa |
|---|---|
| (yok) | Nakliye çalışma alanı |
| Taşıma | Taşıma işleri (liste, pano, yükleme takvimi), Seferler (liste, takvim), Sefer kârlılığı, Müşteri kârlılığı |
| Nakliyeciler | Nakliyeciler, Dış araçlar, Dış şoförler, Nakliyeci teklifleri |
| Belgeler | Belgeler, Belge takvimi |

## Bildirimler

Belgenin bitmesine 30, 15 ve 3 gün kala, bittikten 1 ve 7 gün sonra sorumlusuna. Şoför bağlantısından gelen her bildirim seferin ve işlerin sorumlularına. Nakliyeci faturası anlaşılandan farklı kesinleşirse seferin, müşteri faturası kaldırılırsa işin sorumlusuna.

## Ayarlar

Süresi dolmuş belgenin seferi durdurması, taşıma KDV oranı, tevkifat kodu (624), satış ve alış faturasında tevkifat, Google Haritalar anahtarı (Maps Embed API).

## Kabul kriterleri

`apps/server/tests/logistics.e2e.test.ts`: kendi araçla talepten faturaya, piyasadan araçta kâr ve parsiyel bölüşüm, belge denetimi, şoför bağlantısı, teklif, nakliyeci faturasının sefere dönüşü, gelen faturanın seferlere bölünmesi ve hatırlatmalar. `apps/server/tests/logistics-depot.e2e.test.ts`: depoya giriş ve çıkış, emrin işi izlemesi, iptal, kendi malımız ve izinler.
