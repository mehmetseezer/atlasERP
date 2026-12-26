# ADR-0024: Kayda bağlı yazışma platform servisidir

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Modül Kitapçığı Bölüm 02 (etkinlik akışı, bildirim); ADR-0004 (kuyruk / outbox)

## Bağlam

İç yorum, ek ve geçmiş her kayıtta platformun yan panelinden gelir. Dışarıya yazılan e-posta ise yalnızca `helpdesk`'te var
ve onun bilet kurallarına (SLA, ekip, posta kutusu) bağlı. Aynı ihtiyaç aday, iş emri ve servis fişinde de var.

## Karar

**Üretilen kod değil, ortak servis.** Yazışma yorum ve ekler gibi `core/services` içindedir (`CorrespondenceService`,
`core_messages` tablosu) ve yan panelde "Yazışma" sekmesi olarak görünür. Modül yalnızca kayıt sayfasında bildirir:
`record.messages: { permission, email? }`. Builder bu satırı ve `<modül>.<kayıt>.write-message` iznini üretir; elle yazılmış
modül de aynı satırla kullanır.

**Yetki kaydın yetkisidir.** Her istekte kayıt, modülün kendi sorgusuyla kullanıcının yetkisiyle okunur. Kaydı göremeyen
yazışmayı da göremez; ekip kuralı kendiliğinden geçerlidir. Okumak için kaydı görmek yeter, yazmak ayrı izin ister.

**Gönderim kuyruktandır.** İleti ve iş aynı işlemde yazılır, e-posta işlem dışında gider. Geçici hatada kuyruk yeniden
dener; son denemede hata iletiye yazılır ve "Yeniden gönder" çıkar. İleti silinmez ve değiştirilmez.

**Adresler.** E-posta sistemin adresinden (`ATLAS_MAIL_FROM`) yazanın adıyla çıkar, yanıt yazanın kendi adresine gider.
Alıcı önerisi kaydın metin alanından gelir; izne bağlı ya da gizli alan öneri olamaz.

## Sonuçlar

- Gelen yanıt kayda düşmez. Her iletinin `Message-ID` değeri saklanır; posta kutusu okuma eklenince yanıt bununla eşlenir.
- E-posta gidip sonucu yazılamadan süreç durursa ileti ikinci kez gidebilir; ikisi aynı `Message-ID` değerini taşır.
- Kullanıcının yazdığı iletide dosya eki ve şablon yoktur; metin düz yazıdır. Modülün gönderdiği iletide ek olabilir (ADR-0041).
- İleti alıcı adresi ve metin taşır. Kaydın kişisel verisi silinirken yazışma ayrıca ele alınmalıdır; bugün silen bir adım yoktur.
- Modülün kayıtları kaldırılsa da iletiler yorumlar gibi platform tablosunda kalır.

## Değerlendirilen alternatifler

- **Her kayda ileti tablosu ve ekranı üretmek:** aynı kuyruk ve hata kodu her modülde çoğalır, düzeltmesi yeniden üretim ister.
- **`helpdesk` yazışmasını paylaşmak:** modüller arasında yanlış yönde bağımlılık doğar; bilet kuralları öbür kayıtlara uymaz.
- **Yorumu e-posta olarak göndermek:** iç not ile müşteriye giden metin aynı kutuda karışır; yanlışlıkla dışarı gitme riski yüksektir.
