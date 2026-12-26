# ADR-0047: İnsan kaynakları, proje ve destek modüllerinin isteğe bağlı bağları

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 22 (İnsan kaynakları), 24 (Proje), 25 (Destek) iş kuralları 7, 8 ve 9

## Bağlam

Personel masrafı ödenmeli ve muhasebeleşmeli, proje siparişten açılabilmeli, bilete harcanan süre projeye yazılmalıdır. Üç modül de bu
modüller kurulu değilken tek başına çalışmayı sürdürmelidir. Memnuniyet anketi ise platformda girişsiz sayfa yokken müşteriden puan almalıdır.

## Karar

- **Bağlar isteğe bağlıdır.** hr için finance; accounting için hr; project için hr, product ve sales; helpdesk için project isteğe bağlı
  bağımlılıktır. Karşı modül etkin değilse ilgili adım atlanır ya da elle yapılır.
- **Masrafta borç onayda doğar.** Muhasebe onay olayından fiş üretir, finansın ödeme fişi bu borcu kapatır. Finans yoksa masraf elle "ödendi"
  olarak işaretlenir.
- **Bilete yazılan süre aynı işlemde projeye de yazılır.** Bilet projeye bağlıysa `project.log-time.v1` `source: helpdesk` ile çağrılır; biri
  hata verirse ikisi de yazılmaz. Proje bağlanmadan önce yazılan süre bilette kalır.
- **Birleştirmede kayıt silinmez.** Yazışma ve süreler asıl bilete taşınır, birleşen bilet iptal olur ve asıl bileti gösterir. Ona gelen
  e-posta asıl bilete gider. Yalnızca aynı carinin ya da aynı e-postanın biletleri birleşir; başka müşterinin yazışması açılmaz.
- **Anket e-postayla yanıtlanır.** Müşteri ilk satıra 1-5 arası puanını yazar. Yalnızca talebi açan adresin puanı sayılır ve bilet yeniden
  açılmaz. İlk satır puan değilse ileti olağan yanıttır. Anket ayarı kapalı gelir.

## Sonuçlar

- Süreyi projeye yazan temsilcinin `project.timesheet.create` izni ve projede çalışma hakkı olmalıdır.
- Puan e-postasının okunması için posta kutusunun tanımlı olması gerekir; telefonla alınan puan bilette elle yazılır.

## Değerlendirilen alternatifler

- **Sürenin olayla aktarılması:** projenin kuralına takılan süre sonradan kaybolurdu; kullanıcı hatayı anında görmelidir.
- **İmzalı bağlantıyla girişsiz anket sayfası:** şirket bağlamı olmayan ilk iş verisi ucu olurdu. Müşteri portalıyla birlikte yeniden
  değerlendirilecektir.
