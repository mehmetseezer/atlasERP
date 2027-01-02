# ADR-0083: İnsan kaynakları günün işini söyler; SGK bildirimleri, işe alış, çıkış planı ve toplu işlemler

- **Durum:** Öneri
- **Tarih:** 2027-01-02
- **Kaynak:** Modül Kitapçığı 22 (hr), ADR-0081 ve ADR-0082 (aynı kalıp), ürün sahibinin isteği (modüllerin gerçek işi yürütmesi)

## Bağlam

Personel, istihdam, izin, zimmet ve belge kayıtları doğru çalışıyordu, ama İK'nın günü ekranda yoktu. SGK bildirimlerinin son günü izlenmiyordu. İşe
alınan kişi üç ayrı sayfada açılıyordu. Çıkışta ihbar süresi elle hesaplanıyor, zimmet, hesap ve belge işleri akılda tutuluyordu. Başka programdan geçen
şirket personelini ve kalan izinlerini tek tek giriyordu.

## Karar

- **SGK bildirimi saklanmaz, bulunur** (`application/sgk-filings.ts`). Giriş ve çıkış istihdam döneminden, çalışılmadığına dair bildirim onaylı rapordan
  çıkar. `hr_sgk_filings` yalnızca verilenin satırını tutar; olayın tarihi sonradan değişirse bildirim yeniden istenir. Girişi bildirilmiş taslak dönem
  silinemez.
- **Süreler** (`domain/sgk.ts`): giriş bir gün önce, inşaat, balıkçılık ve tarımda aynı gün; çıkış on gün; rapor, bittiği ayı izleyen ayın 26'sı. Üç takvim
  gününden kısa rapor için bildirim istenmez.
- **Takip ayarla başlar.** Başlangıç tarihi girilmeden hiçbir bildirim gecikmiş görünmez.
- **Kontrol listesi kaynağından okunur** (`GetEmploymentJourney`). Giriş ve çıkış adımları işaretlenmez; iş yapılınca kendiliğinden tamamlanır. Başka
  modüller `hr.employment-steps` noktasından adım ekler. Bordro ücret tanımını, çıkış hesabını ve ibranameyi buradan söyler.
- **İşe alış tek komuttur** (`HireEmployee`): kart, kimlik ve istihdam kendi komutlarıyla aynı transaction'da açılır. Biri reddedilirse hiçbiri kalmaz.
- **Çıkış planı** bildirim tarihinden kıdemi, ihbar süresini ve son günü gösterir. İhbar kademeleri yürürlük tarihli parametredir (`hr.notice.rules`).
  Plan istihdam kaydına yazılır, yeni bir kayıt türü açılmaz.
- **Personel aktarma önce denetler.** Sorunlu satır varken hiçbir kayıt oluşmaz. Yazılan kalan izin esastır: kıdemden doğan haklarla farkı devir satırı
  olur, eksi olabilir.
- **Toplu izin** onaylı yazılır ve ayrı izin ister (`hr.leave-request.bulk`). Engeli olan kişi atlanır ve adı gösterilir.
- **Çıktılar:** çalışma belgesi, izin formu, yıllık izin kayıt belgesi. İbraname tutarların bulunduğu bordrodadır; yalnızca yazılı alacakları kapsar ve
  çıkıştan bir ay geçmeden uyarır.
- **Sabah işi** (`hr.reminders`) ayarlardaki sorumluya son günü gelen bildirimi, biten sözleşmeyi ve son çalışma gününü; onaylayana iki gündür bekleyen
  izni bildirir.

## Sonuçlar

- SGK'ya gönderim yapılmaz; bildirildiği elle kaydedilir.
- Son gün hafta sonuna ya da tatile rastlasa da takvim günü gösterilir; kaydırma kuralı doğrulanmadığı için erken olan gün seçildi.
- Sözleşmeyle uzatılan ihbar süresi hesaba girmez. İş kazası bildirimi, engelli kotası, disiplin süreci ve KVKK saklama süresi bu dilimde yoktur.
- Aktarılan sözleşmeler belirsiz sürelidir; belirli süreliler sonradan düzeltilir.

## Değerlendirilen alternatifler

- **Bildirimleri istihdam kaydına alan olarak eklemek:** tarih değişince hangi bildirimin geçerli olduğu anlaşılmazdı; rapor bildirimi de dışarıda kalırdı.
- **Elle işaretlenen kontrol listesi:** işaret ile gerçek durum ayrışırdı (ADR-0082 ile aynı gerekçe).
- **Aktarımda geçmiş izinleri tek tek istemek:** şirketlerin elinde çoğunlukla yalnızca kalan gün vardır.
