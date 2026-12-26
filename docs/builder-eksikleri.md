# Module builder: CRM ile sınama

`addons/crm`, Modül Kitapçığı Bölüm 19'dan module builder ile üretildi. Tanımlar `addons/crm/builder/` altındadır ve
`/_dev/builder` ekranından değiştirilebilir. Kitapçığın altı kabul kriteri `apps/server/tests/crm.e2e.test.ts` içinde
"kabul 1" ile "kabul 6" adlarıyla sınanır.

## Sınama sırasında builder'a eklenenler

| İhtiyaç | Çözüm |
| --- | --- |
| Kayıp ya da eleme nedeni olmadan kapatılamaz | Düğmede `requireFields` |
| Aday görüşme sırasında da düzenlenir | Durumda `editable` |
| Var olan cariye bağlanan aday yeni cari açmaz | Düğmede `call.once` |
| Huni ekranı (kabul 4) | `board` |
| Aşamaya özgü zorunlu alanlar (kabul 4) | `requiredBy` |
| Aşama seçilince olasılığın gelmesi | Alanda `copyFrom` |
| Ağırlıklı gelir (kabul 5) | `measures` ve raporda `states` |
| Kendi kayıtları (kabul 6) | `ownership` ve `read-all` izni |
| Bir fırsattan ikinci teklif (kabul 3) | Aynı durumda kalan düğme |
| CRM'in olayları | `publishes` |
| Atama bildirimi, aktivite ve kapanış hatırlatması | `notifies`, `reminders` |
| Aktivite takvimi, etkinlik akışı, özel alanlar | `calendar`, `timeline`, `customFields` |
| Sahip alanında oturumdaki kullanıcı | Varsayılan `me` |

Biçimleri README "Görünüm ve otomasyon" başlığındadır.

## CRM'de elle yazılanlar

İş kuralıdır; builder üretmez.

- Mükerrer aday ve cari taraması ile uyarısı (kabul 1): `domain/duplicates.ts`, `application/lead-duplicates.ts`.
- Bütün teklifler kaybedilince fırsatın kaybedilmesi ve satışın kayıp nedeninin CRM'e çevrilmesi (kabul 3), ilk onaylı
  siparişte potansiyel carinin müşteri olması (kabul 2): `infrastructure/adapters/sales-events.ts`.
- Aday puanı ve sıcak aday bildirimi: `domain/scoring.ts`, `application/lead-scoring.ts`. Kural kaydı builder'dandır.
- Web formunun dışarıya açık sayfası ve gönderimi: `application/web-form-submission.ts`. Form kaydı builder'dandır.
- Aylık satış tahmini: `application/forecast.ts`.
- Ekip liderinin üyelerinin kayıtlarını görmesi: `infrastructure/adapters/teams.ts`. Ekip ve hedef kayıtları `sales` modülündedir.

## Diğer modüllerde yapılan değişiklik

- `sales`: potansiyel cariye de teklif açılır; teklif kaynağını (`source`) saklar ve olaylarında `opportunityRef` olarak verir.
- `base`: vergi dairesine bağlanabilmek için `GetTaxOffice` sorgusu.

## Henüz olmayanlar

- Dönüşüm oranı ve kampanya getirisi hesapları.
- Sıradaki aktivitesi olmayan fırsat uyarısı ve teklif gönderilince geçilecek aşama ayarı.
- E-postadan aday alma ve içe aktarma, e-posta eşitleme, İYS.
- Saatli hatırlatma: tarih alanları saatsizdir.

# Sabit kıymetler (assets)

`addons/assets`, Modül Kitapçığı Bölüm 21'in MVP kapsamıyla builder'dan üretildi. Tanımlar `addons/assets/builder/`
altındadır. Kabul kriterleri `apps/server/tests/assets.e2e.test.ts` içinde sınanır.

## Builder'da eksik çıkanlar

Aşağıdakiler üretilen dosyada elle tamamlandı; builder'a eklenmedi.

| İhtiyaç | Bugünkü durum |
| --- | --- |
| Sınıf seçilince yöntemin gelmesi | `copyFrom` seçim alanında çalışmaz |
| Sistemin hesapladığı alan (toplam, kâr/zarar) | Builder'da artık var (`readOnly`); bu modülde elle yazılmış hâli duruyor |
| Düğmesi olmayan durum (tamamı ayrıldı, elden çıkarıldı) | Durum yalnız düğmeyle değişir; kodun koyduğu durum tanımlanamaz |
| Alış faturasının her satırına bir kayıt | `listens` olay başına tek kayıt açar |
| Yalnız satışta fatura taslağı açılması | Düğmedeki `call` koşula bağlanamaz |
| Yalnız olaydan doğan kayıt (bekleyen edinim) | Elle oluşturma ve silme kapatılamaz |
| "Garantisi 30 gün içinde bitenler" | Sayfa koşulunda "şu kadar gün içinde" artık var; bu sayfa hâlâ "bu ay" kullanır |
| İşlemler, Kurulum gibi menü grupları | Builder'da artık var (kayıtta `menu`); bu modülün menüsü elle düzenlenmiş |
| Olayda satır listesi | Olay alanları tekil değerdir |

## Elle yazılan iş kuralları

- Amortisman planı, azalan bakiyeler ve dönem hesabı: `domain/depreciation.ts`.
- Planlama, dönem kesinleştirme ve satırların kilidi: `application/schedule.ts`.
- Finansla bağlantı: `infrastructure/adapters/finance-events.ts` (bekleyen edinim), `disposal-invoice.ts` (satış faturası taslağı).
- Bekleyen edinimin karta bağlanması: `infrastructure/adapters/acquisition-cards.ts`.

## Henüz olmayanlar

- Kıst amortisman (kabul 3, v1.1). Ocak dışında alınan binek otomobil taslakta kalır, kullanıma alınamaz.
- Muhasebe fişi: `accounting` modülü `assets` olaylarını v1.1'de tüketecek; bugün olay yayımlanır, fiş oluşmaz.
- Önceki yıllardan devreden kıymette açılış birikmiş amortismanı: ilk çalıştırma geçmiş ayların tamamını ayırır.
- İptal edilen alış faturasının bekleyen edinimi kendiliğinden kapanmaz; "yok say" ile kapatılır.

## Mevzuat dayanağı

Aralık 2026'da resmi kaynaklarla karşılaştırıldı:

- [VUK](https://www.mevzuat.gov.tr/MevzuatMetin/1.4.213.pdf) mükerrer 315: azalan bakiyelerde oran normalin iki katı, en
  çok %50; son yıla kalan değer tamamen ayrılır. Yöntem bilanço esasına göre defter tutanlara açıktır; modül bunu denetlemez.
- VUK 313: doğrudan gider yazma sınırı 2026 için 12.000 TL (588 sıra no.lu tebliğ).
- VUK 320: binek otomobilde kıst amortisman; ay kesri tam sayılır, kalan tutar son yıla eklenir. Kiralama ya da işletme
  amacıyla kullanılan otomobiller kapsam dışıdır.
- Hazır sınıfların ömürleri GİB'in Aralık 2024 tarihli
  [oran tablosuyla](https://cdn.gib.gov.tr/api/gibportal-file/file/getFileResources?objectKey=arsiv%2Fyardim-kaynaklar%2Fyararli-bilgiler%2FAmortismanOranlariTablosu.pdf)
  aynıdır. Sonraki değişiklik ayrıca aranmadı. Makinede ömür sektöre göre değişir (hazır değer 10 yıl), binada yapı türüne
  göre (hazır değer beton, kargir ya da çelik).

# İnsan kaynakları (hr)

`addons/hr`, Modül Kitapçığı Bölüm 22'nin MVP kapsamıyla builder'dan üretildi. Tanımlar `addons/hr/builder/`
altındadır. Kabul kriterleri `apps/server/tests/hr.e2e.test.ts` içinde sınanır.

## Builder'da eksik çıkanlar

Aşağıdakiler üretilen dosyada elle tamamlandı; builder'a eklenmedi.

| İhtiyaç | Bugünkü durum |
| --- | --- |
| Sistemin yazdığı alan (izin günü, personelin durumu, kalan izin) | Builder'da artık var (`readOnly`); bu modülde elle yazılmış hâli duruyor |
| Düğmenin ek bilgi istemesi (ret nedeni, yeni bitiş tarihi) | Builder'da artık var (düğmede `ask`); bu modülde elle yazılmış hâli duruyor |
| "Kendisi ve ekibi" kayıt kuralı | Üyelik listesine göre ekip artık var (`ownership.team`); buradaki kural yönetici zincirine bakar ve elle yazılıdır |
| Bir kaydın durumunun başka kayıttan gelmesi (personel ve istihdam) | Olay ya da elle yazılmış kod gerekir |
| Şifreli ve maskeli alan (TCKN, IBAN) | Builder'da artık var (`secret`); bu modülde elle yazılmış hâli duruyor |
| Koşullu benzersizlik (personel başına tek açık dönem) | Migration elle tamamlandı |
| Personel, İzin, Kurulum gibi menü grupları | Builder'da artık var (kayıtta `menu`); bu modülün menüsü elle düzenlenmiş |

## Elle yazılan iş kuralları

- Hak ediş, çalışma takvimi ve gün sayımı: `domain/leave.ts`; bakiye ve talep denetimi: `application/leave.ts`.
- İşe başlatma, görev değişikliği, işten çıkış: `application/employment-rules.ts`.
- Yönetici zinciri ve ekip görünürlüğü: `application/people.ts`.
- Kimlik bilgileri: `application/identity.ts`. Açık değer, görüntüleme denetim kaydına yazıldıktan sonra bir dakika okunur.
- Yıl dönümü hak edişi ve deneme süresi hatırlatması: `application/daily.ts` (`ATLAS_HR_DAILY_CRON`, varsayılan her sabah 06.00).

## Bilinmesi gerekenler

- Ekip kuralı personel ve izin taleplerinde geçerlidir. İstihdam dönemi ve hak ediş listeleri İK ekranıdır; bu izinleri
  alan kullanıcı şirketin tamamını görür.
- Onaylayan yöneticinin rolünde `base.approval.read` izni de olmalıdır; onay kuralları bu izinle denetlenir.
- Cumartesi iş günü sayılmaz ve avans izin kapalıdır; ikisi de modül ayarından değişir.

## Henüz olmayanlar

- Zimmet (kabul 5), belgeler, vardiya, masraf, self-servis ve organizasyon şeması (v1.1).
- Saatlik izin, vekâlet, yer altı işlerinde dört gün ek izin ve ücretsiz izin süresinin kıdemden düşülmesi.
- `base` onay kurallarındaki yönetici adımı `hr` yöneticisini kullanmaz.
- Dini bayramlar her yıl elle eklenir; hazır liste 2026 ve 2027'yi kapsar. Tatili girilmemiş yılda talep ekranı uyarır.

## Mevzuat dayanağı

Aralık 2026'da karşılaştırıldı:

- [4857 sayılı Kanun](https://www.mevzuat.gov.tr/MevzuatMetin/1.5.4857.pdf): md. 53 (14, 20 ve 26 gün; 18 yaş ve altı ile
  50 yaş ve üstünde en az 20), md. 54 (aynı işverendeki süreler birleşir), md. 56 (tatiller izinden sayılmaz), md. 59
  (kullanılmayan izin çıkışta ücrete döner), md. 15 (deneme süresi), md. 74 (doğum izni 24, çoğul gebelikte 26 hafta),
  ek md. 2 (evlilik ve ölüm 3, babalık 10 gün).
- [2429 sayılı Kanun](https://www.mevzuat.gov.tr/MevzuatMetin/1.5.2429.pdf): resmî tatiller; arife 13.00'ten sonra tatildir.
- 2026 ve 2027 dini bayram tarihleri haber kaynaklarından alındı
  ([2026](https://www.islamveihsan.com/2026-dini-gunler.html),
  [2027](https://www.cnnturk.com/turkiye/2027-resmi-tatiller-takvimi-dini-bayramlar-resmi-tatil-gunler-ne-zaman-2027-ramazan-ve-kurban-bayrami-tarihleri-3447415)).
- SGK çıkış kodları resmî kaynaktan doğrulanmadı; [ikincil kaynaktan](https://www.muhasebetr.com/sgk-isten-cikis-kodlari/)
  alındı. Bildirge vermeden önce SGK listesiyle karşılaştırılmalıdır.

# Proje (project)

Proje, ekip üyesi, görev durumu, görev ve zaman kaydı kayıt türleri, ayarlar, olaylar ve "Proje özeti" sayfası builder
ile üretildi; tanımlar `addons/project/builder/` içindedir. Haftalık çizelge, zaman onayı, faturalama ve bütçe takibi
ekranları elle yazıldı.

## Builder'da eksik çıkanlar

| İhtiyaç | Bugünkü durum |
| --- | --- |
| Sistemin yazdığı alan (fatura, faturalanan ücret, ret nedeni) | Builder'da artık var (`readOnly`); bu modülde elle yazılmış hâli duruyor |
| Düğmenin neden sorması ve düğmesiz geçiş ("Faturala" yalnızca faturalama ekranından) | Neden sorma artık var (`ask`); her geçişe hâlâ düğme üretilir |
| Ekip üyeliğine göre görünürlük | Builder'da artık var (`ownership.team`); bu modülde elle yazılmış hâli duruyor |
| İzne bağlı alan (saatlik maliyet) | Builder'da artık var (alanda `permission`); bu modülde elle yazılmış hâli duruyor |
| Panoyu bağlı kayda göre süzmek ve projeye özel sütunlar | Pano bütün kayıtları ve durumları gösterir |
| Satırları birlikte seçip işlem yapmak (toplu onay, faturalama) | Düğmeyi seçilen kayıtlarda çalıştırmak artık var (`bulk`); seçilenlerden tek belge açmak (faturalama) elle yazılır |
| İsteğe bağlı modülün komutunu çağırmak (finance) | Bağlayıcı elle yazılır |
| Var olan simgenin denetimi | Simge kümesinde olmayan ad kabul edilir, ekranda dolu kare çıkar |
| Menü grupları | Builder'da artık var (kayıtta `menu`); bu modülün menüsü elle düzenlenmiş |

## Elle yazılan iş kuralları

- Zaman ve fatura hesabı: `domain/time.ts`, `domain/billing.ts`.
- Görünürlük: `application/access.ts`. Zaman kaydı kuralları: `application/time.ts`; onay adımları: `application/timesheet-steps.ts`.
- Haftalık çizelge ve toplu onay: `application/timesheet-week.ts`. Faturalama: `application/billing.ts`. Bütçe: `application/budget.ts`.

## Bilinmesi gerekenler

- Yalnızca "Zaman ve malzeme" projesi faturalanır. Ücret ekip üyesinden, yoksa projeden gelir.
- Zamanı faturalayan kullanıcıda `finance.invoice.create` izni de olmalıdır.
- Fatura iptal edilince ya da taslağı silinince kayıtlar onaylı durumuna döner. Taslaktan tek satır çıkarmak kayıtları
  geri döndürmez; taslağı silip yeniden faturalayın.
- Bütçe tutarı, onaylı sürenin saatlik maliyetiyle karşılaştırılır. Maliyeti `project.cost.read` izni olan görür.
- Kişi adları `base.user.read` izni olmayan kullanıcıda boş kalır.

## Henüz olmayanlar

- Gantt ve bağımlılık, kilometre taşı ve hakediş (kabul 3), masraf, kârlılık, satış siparişinden proje (kabul 4), kapasite (v1.1).
- Göreve birden çok kişi atama; TRY, USD, EUR ve GBP dışındaki para birimleri.

# Destek (helpdesk)

Ekip, ekip üyesi, kategori, SLA politikası, yanıt şablonu, e-posta adresi ve bilet kayıt türleri, ayarlar, olaylar, pano
ve rapor builder ile üretildi; tanımlar `addons/helpdesk/builder/` içindedir. Yazışma, SLA saati, atama ve e-posta elle
yazıldı.

## Builder'da eksik çıkanlar

| İhtiyaç | Bugünkü durum |
| --- | --- |
| Kayda bağlı yazışma (yanıt, iç not, ek adı) | Kayıttan e-posta yazmak ve gönderimini izlemek artık var (`messages`); gelen e-posta ve bilet kuralları bu modülde elle yazılıdır |
| Listede başka tablodan hesaplanan sütun (SLA hedefi) ve hazır süzgeçli listeler (Biletlerim, Ekibimin biletleri) | Elle yazılır |
| Parola alanı | Yok (`secret` alanı açık okunabildiği için parolaya uygun değildir); değer `ctx.secrets` ile elle saklanır |
| Saat (SS:DD) ve e-posta biçimi | Builder'da artık var (metin alanında `format`); bu modülde elle yazılmış hâli duruyor |
| İki alanın birlikte tekilliği (ekip ve kullanıcı) | Builder'da artık var (kayıtta `unique`); bu modülde elle yazılmış hâli duruyor |
| Ekip üyeliğine göre görünürlük | Builder'da artık var (`ownership.team`); bu modülde elle yazılmış hâli duruyor |
| Menü grupları | Builder'da artık var (kayıtta `menu`); bu modülün menüsü elle düzenlenmiş |

## Elle yazılan iş kuralları

- SLA saati: `domain/sla.ts`, `application/clock.ts`; uyarı, aşım ve kendiliğinden kapanma: `application/sla-queries.ts`.
- Biletin açılması ve değişmesi: `application/flow.ts`. Atama: `application/assignment.ts`. Görünürlük: `application/access.ts`.
- Yazışma ve gelen e-postanın eşlenmesi: `application/messages.ts`, `domain/mail.ts`. E-posta işleri: `application/mail-jobs.ts`.
- Posta kutusu okuma platformdadır (`apps/server/start/mailbox.ts`) ve `mail` yeteneği isteyen her modül kullanabilir.

## Bilinmesi gerekenler

- Posta kutusu IMAP ile, yalnızca okunarak izlenir; iletiler silinmez ve okundu işaretlenmez. İlk okumada eski iletiler
  alınmaz. Kutular iki dakikada bir okunur.
- Yanıt, sistemin gönderen adresinden (`ATLAS_MAIL_FROM`) çıkar; müşterinin yanıtı destek adresine gelir (Reply-To).
  `ATLAS_MAIL_TRANSPORT=log` iken ileti gönderilmez, yalnızca loga yazılır.
- Parola saklamak için `ATLAS_FIELD_KEYS` ya da `APP_KEY` gerekir.
- SLA saati `hr` kuruluysa onun çalışma takvimini kullanır; değilse hafta içi günler çalışma günüdür ve tatil bilinmez.
- Ekler dosya olarak alınmaz; adları yazışmada görünür, dosya posta kutusundadır.
- Hazır SLA politikalarındaki 30 günlük tüketici şikâyeti süresi kitapçıktan geldi, mevzuatla karşılaştırılmadı; politika kapalı gelir.

## Henüz olmayanlar

- Bilgi bankası, memnuniyet anketi, birleştirme, proje zaman kaydı (kabul 5), satış siparişinden SLA (v1.1).
- SLA ve temsilci başarım raporu, bilette ilgili sipariş ya da ürün, kişisel veri saklama süresi ayarı.

# Üretim (manufacturing)

İş merkezi, rota, ürün reçetesi ve iş emri kayıt türleri, satırlar, ayarlar, durumlar, olaylar, pano, takvim ve rapor
builder ile üretildi; tanımlar `addons/manufacturing/builder/` içindedir. Rezervasyon, tüketim, üretim bildirimi, maliyet
ve siparişe üretim elle yazıldı.

## Builder'da eksik çıkanlar

| İhtiyaç | Bugünkü durum |
| --- | --- |
| Sistemin yazdığı alan (kaynak, üretilen miktar, gerçekleşen tarih) | Builder'da artık var (`readOnly`); bu modülde elle yazılmış hâli duruyor |
| Girdi isteyen düğme (miktar, lot, gerekçe) | Kaydın alanını soran düğme artık var (`ask`); kayıtta saklanmayan girdi (lot, miktar) elle yazılır |
| Durum geçişinde çalışan ek adım (rezervasyon, maliyet) | `transition` elle genişletildi |
| Kaydın altında başka tablodan gelen bölümler (malzeme, operasyon) | Elle yazılır |
| Sayı alanında en az ve en çok değer | Builder'da artık var (`min`, `max`); bu modülde denetim elle yazılı |
| Seçeneği başka alana bağlı liste (ürünün reçeteleri) | Bütün reçeteler listelenir; uyumsuz seçim kaydederken reddedilir |
| Ürün ekranında reçete paneli | Panel yuvası ürünü verir, reçete varyanta bağlıdır |
| Menü grupları | Builder'da artık var (kayıtta `menu`); bu modülün menüsü elle düzenlenmiş |

## Elle yazılan iş kuralları

- Hesaplar: `domain/planning.ts`. Reçete kuralları ve döngü: `application/bom-rules.ts`. Reçete patlatma: `application/explode.ts`.
- Serbest bırakma, tüketim, bildirim, kapanış ve maliyet: `application/production.ts`. Atölye komutları: `application/shopfloor.ts`.
- Siparişe üretim ve gelen malzemenin rezervasyonu: `application/make-to-order.ts`.
- Planlama tahtası: hesap `domain/schedule.ts`, `application/planning-board.ts` (ADR-0018). Atölye ekranı ve operatör kartı:
  `application/shopfloor-queries.ts` (ADR-0019).
- Fason: `application/subcontract.ts` ve `subcontract-rules.ts`; stokta ve satın almada aynı adlı dosyalar (ADR-0020).
- Stok tarafı: `addons/stock/application/production.ts` ("Üretim hareketleri" listesi).
- İhtiyaç planlaması: hesap `domain/mrp.ts`, veri toplama `application/mrp-data.ts`, çalıştırma `application/mrp.ts`, öneri kabulü
  `application/mrp-suggestions.ts`. Tarihli talep ve arz stoktan gelir (`addons/stock/contracts/planning.ts`); açık talep ve
  siparişleri satın alma, stokun "beklenen giriş" noktasından bildirir.

## Bilinmesi gerekenler

- Mamul stoka standart maliyetle girer; iş emri kapanınca giriş maliyeti gerçekleşene çekilir. Genel gider payı, işçilik
  ve makine tutarının yüzdesidir.
- Üst sınır (planlanan miktar ve tolerans) sağlam üretime uygulanır; fire bu sınıra girmez ama malzemesi düşer.
- Atölyede hiç başlatılmayan operasyon, iş emri kapanırken standart süresiyle bitmiş sayılır.
- Reçetedeki "Operasyon sırası" malzemenin hangi operasyon bitince düşeceğini söyler; boşsa üretim bildiriminde düşer.
- Eksik malzeme ikmal önerisi olarak satın almaya gider. Üretilen yarı mamulün eksiği için
  iş emrini ihtiyaç planlaması önerir.
- Atölyede çalışan rolün stok izinleri de olmalıdır; hazır "Üretim operatörü" rolü bunları içerir.
- İhtiyaç planlaması her çalıştırmada bekleyen önerileri baştan yazar; kabul edilenler kalır, yok sayılan öneri değişmedikçe
  yok sayılır. Süreler takvim günüdür, kapasiteye bakılmaz. Şirketin bütün depoları ayrı ayrı planlanır, depolar arası
  transfer önerilmez.
- Kitapçıkta olmayıp D365 ana planlamasından alınanlar: kat, en çok ve dönemlik sipariş miktarı, en az / en çok stok seviyesi,
  dondurulan günler, açık belgeler için öne al, ertele, azalt ve iptal önerileri, gecikme hesabı, ihtiyaç profili.
- Satın alma önerisi kabul edilince ikmal önerisi arka planda oluşur; hemen ardından yeniden planlanırsa aynı ihtiyaç bir kez
  daha önerilebilir. Satın alma modülü kurulu değilse kabul edilen öneri arz sayılmaz.
- Satın alma belgesine ait değişiklik önerisi belgeyi değiştirmez; kabul "yapıldı" işaretidir.
- Gece planlaması ayardan açılır; saati `ATLAS_MRP_CRON` ile değişir (varsayılan `0 2 * * *`). Sonuç, planlamayı en son elle
  çalıştıran kullanıcıya bildirilir.

## Henüz olmayanlar

- OEE raporu, yan ürün, alternatif malzeme (v1.1).
- Atölye ekranında PIN ile giriş; bugün oturum açan kullanıcı ya da operatör kartı.
- Planlama tahtasında sonlu kapasite: aşım gösterilir, iş otomatik kaydırılmaz.
- İhtiyaç planlamasında çalışma takvimi, kapasite ve depolar arası transfer önerisi.
- Üretim değerleme kayıtlarının muhasebe fişine dönüşmesi.

---

# Bakım (maintenance)

Modül Kitapçığı 27'nin MVP'si ile v1.1'den sayaç planı, iş merkezi eşlemesi, MTBF/MTTR ve bakım takvimi. On kayıt türü builder ile
üretildi; tanımlar `addons/maintenance/builder/` içindedir. Kararlar: ADR-0025, 0026, 0027.

## Builder'da eksik çıkanlar

- İsteğe bağlı modüle bağlantı alanı kurulamıyor. İş merkezi, sabit kıymet ve parça ürünü metin alanı olarak üretildi; seçim
  listesi ve "kurulu değilse gizle" kuralı elle yazıldı (`presentation/http/outside.ts`).
- Metin alanı olmayan kayıtta başlık, ilk metin alanından alınıyor: bildirimde "Ret nedeni", okumada "Not" başlık oluyordu. Başlık artık seçilebiliyor (`title`).
- Yalnızca sistemin doldurduğu alanlar yeni kayıt formunda da boş görünüyordu; artık kayıt açılınca görünür.
- Satırlı kayıtta kullanılmayan bir içe aktarma (`ValidationError`) üretiliyor; lint hata veriyor.
- Soru soran geçişi olan formda `asked` adı `@if` içinde tanımlanıyor; sonrasına `@include` konursa sayfa açılmıyordu; artık dışında tanımlanır.

## Elle yazılan iş kuralları

- Hesaplar: `domain/` (sonraki hedef, sayaç toplamı, kontrol sonucu, maliyet, göstergeler).
- Durum ve duruş: `application/equipment-status.ts`. İş merkezi eşlemesi: `application/workcenter-sync.ts`.
- Planların çalışması: `application/planning.ts`. İş emri açma ve adımları: `application/work-order-open.ts`, `work-order-flow.ts`.
- Kontrol, parça, işçilik ve bulgular için iş emri: `application/work-order-execution.ts`, `work-order-check.ts`.
- Kimin neyi gördüğü: `application/access.ts`.

## Bilinmesi gerekenler

- Teknisyen kendi, ekibinin ve kimseye atanmamış iş emirlerini görür; tümü için `maintenance.work-order.read-all` gerekir.
- Kritikliği A olan ekipmanın bildirimi acil olur ve durduğunda ekip şefine bildirim gider.
- MTBF 7 gün 24 saat üzerinden hesaplanır; vardiya dikkate alınmaz.
- D365 Asset Management'tan alınanlar: hedefin bitişten ya da plan tarihinden sayılması, sayaç değişiminde toplamın sürmesi,
  duruşun ayrı kayıt olması.

## Henüz olmayanlar

- Kestirimci bakım (sensör verisi), teknisyen kapasite planlaması, ileri tarihli bakım çizelgesi.
- Hazır İSG kontrol listeleri. Yasal periyotlar doğrulanmadığı için şablon konmadı.
- Parça rezervasyonu ve eksik parçanın satın alma önerisine dönüşmesi.
- Bakım maliyetinin muhasebe fişi.

---

# Kalite (quality)

Modül Kitapçığı 28'in MVP'si ile v1.1'den proses ve çıkış kontrolü, AQL, tedarikçi puanı ve kalibrasyon. Kayıt türleri builder ile
üretildi; tanımlar `addons/quality/builder/` içindedir. Kararlar: ADR-0028, 0029.

## Builder'da eksik çıkanlar

- İsteğe bağlı modüle bağlantı alanı kurulamıyor; depo ve iş merkezi yine elle bağlandı (`presentation/http/outside.ts`).
- Kısaltmayla başlayan adların ilk harfi küçülüyor: "Yeni aQL tablosu", "Yeni dÖF". Builder'da düzeldi; bu modülün üretilmiş dosyaları eski hâlinde.
- Kaydın durumuna göre kilitlenen alan tanımlanamıyor; belgeden gelen malın alanları elle kilitlendi.
- Başlık alanı seçilemiyor; muayenede lot no başlık oluyordu.
- Başka kaydın satırlarından üretilen ölçüm tablosu gibi tablo girişi yok.

## Elle yazılan iş kuralları

- Hesaplar: `domain/` (plan eşleme, örnekleme, ölçüm değerlendirme, karar).
- Muayene: `application/inspection-open.ts`, `inspection-sheet.ts`, `inspection-flow.ts`.
- Uygunsuzluk ve DÖF: `application/ncr-flow.ts`, `capa-flow.ts`. Karantina: `application/goods.ts`.
- Tedarikçi red oranı: `application/supplier-scores.ts`.
- Stok ve üretim bağlantısı: `infrastructure/adapters/`.

## Henüz olmayanlar

- Ölçüm dağılımı, Cpk ve SPC grafikleri.
- Doküman yönetimi ve iç denetim planlaması.
- İade kararından satın alma iadesini otomatik açmak.

---

# Bordro (payroll)

Modül Kitapçığı 23'ün MVP'si. Kayıt türleri builder ile üretildi; tanımlar `addons/payroll/builder/` içindedir. Karar: ADR-0030.

## Builder'da eksik çıkanlar

- Geçerlilik tarihli kayıt türü yok; tarih aralığının çakışmaması ve kullanılmış kaydın kilitlenmesi elle yazıldı.
- Hazır veri paketi (kaynaklı, var olanı değiştirmeyen) üretilemiyor.
- Kayda iş kuralı eklemek için üretilen dosyaya parametre eklemek gerekiyor (`rules`, `steps`).
- Hesaplanan alt kayıt (pusula ve satırları), rapor ve yazdırma görünümü üretilemiyor.
- Olay sözleşmesinde liste alanı tanımlanamıyor; masraf merkezi toplamları elle eklendi.

## Elle yazılan iş kuralları

- Hesaplar: `domain/` (parametre, pusula, puantaj, çıkış).
- Kayıt kuralları: `application/record-rules.ts`. Dönem akışı: `application/payroll-run.ts`.
- Puantajın doldurulması: `application/timesheet-fill.ts`. Çıkış: `application/termination-calc.ts`.
- Raporlar ve banka listesi: `application/payroll-reports.ts`, `slip-queries.ts`.
- İK, takvim ve finans bağlantısı: `infrastructure/adapters/`. Ödeme talebi: `addons/finance/application/payment-requests.ts`.

## Henüz olmayanlar

- Çıkış ödemesinin (kıdem, ihbar, izin) muhasebe fişi ve finansta ödeme talebi.
- SGK ve GİB'e doğrudan gönderim; listeler dosya olarak alınır.
- Prim tavanını aşan ikramiyenin sonraki aylara devri ve otomatik fark bordrosu.
- Yöneticinin ekibinin ücretini görmesi, şube bazında kayıt kuralı, hatırlatma bildirimleri.

# Perakende satış (pos)

Modül Kitapçığı 30'un MVP'si ve v1.1'i. Kayıt türleri builder ile üretildi; tanımlar `addons/pos/builder/` içindedir. Karar: ADR-0033.

## Builder'da eksik çıkanlar

- Yalnızca iş akışıyla açılan kayıt türü (vardiya, fiş, hediye çeki) tanımlanamıyor; üretilen form, oluşturma ve silme elle kaldırıldı.
- Başka modülün kaydına bağlı alan (depo, fiyat listesi, kasa, kullanıcı) metin olarak üretiliyor; seçim listeleri elle yazıldı.
- Satırlı alt kayıt (fiş satırı, ödeme), JSON uçları, dokunmatik ekran, rapor ve yazdırma görünümü üretilemiyor.

## Elle yazılan iş kuralları

- Hesaplar: `domain/` (fiş tutarı, iade payı, vardiya sayımı). Tarayıcıdaki karşılığı: `packages/ui/js/lib/pos_cart.js`.
- Satış ve cihaz: `application/sale.ts`, `checkout.ts`. İade: `returns.ts`. Hediye çeki: `gift-cards.ts`.
- Vardiya: `application/shift-operations.ts`, `shift-count.ts`. Finans ve stok aktarımı: `posting.ts`.
- Yazar kasa: `contracts/ecr.ts`, deneme sağlayıcısı `infrastructure/providers/test-ecr.ts`.

## Henüz olmayanlar

- Gerçek yazar kasa ve banka POS cihazı bağlantısı.
- Bağlantı yokken kasa sayfasının yeniden yüklenmesi.
- Gider pusulası; birden çok vergili ürünün kasada satışı.
