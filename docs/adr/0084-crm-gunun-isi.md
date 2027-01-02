# ADR-0084: CRM kimi aramak gerektiğini söyler; takip listesi, görüşme kaydı, adaydan teklife geçiş ve aday aktarma

- **Durum:** Öneri
- **Tarih:** 2027-01-02
- **Kaynak:** Modül Kitapçığı 19 (crm) iş kuralı 1, 3 ve 7, ADR-0083 (aynı kalıp), ürün sahibinin isteği (modüllerin gerçek işi yürütmesi)

## Bağlam

Aday, fırsat ve aktivite kayıtları doğru çalışıyordu, ama çalışma alanı yalnızca kayıt sayıyordu. Uzun süredir görüşülmeyen fırsatı kimse söylemiyordu.
Görüşmenin sonucunu yazmak, adayı ilerletmek ve sonraki aramayı planlamak ayrı sayfalardaydı. Adaydan teklife beş adımda gidiliyor, vergi numarası
bilinmeyen adayın carisi açılamadığı için teklif de hazırlanamıyordu. Fuar listesi tek tek giriliyordu.

## Karar

- **Takip listesi saklanmaz, bulunur** (`application/follow-ups.ts`, kural `domain/follow-up.ts`). Bir kayıt bir nedenle görünür: geciken ya da bugünkü
  iş, aranmamış yeni aday, geçmiş kapanış tarihi, takip günü gelen teklif, sessizlik, sonraki adımın olmaması. İleri tarihli planı olan kayıt sessiz
  sayılmaz.
- **Ulaşılamayan arama görüşme değildir.** Aktivite sonucu `reached` ya da `no_answer` olur; ikincisi sessizliği bozmaz, adayı ilerletmez, puana girmez.
  Biten görev de sessizliği bozmaz ve adayı ilerletmez.
- **Görüşme kaydı tek komuttur** (`LogContact`): sonucu yazar, yeni adayı "Görüşüldü" yapar, sahipsiz kaydı görüşene verir, sonraki adımı açar.
- **Dönüşüm tek komuttur** (`ConvertLeadToOpportunity`): cari, ilgili kişi, fırsat ve istenirse teklif modüllerin kendi komutlarıyla aynı transaction'da
  açılır. Planlı aktiviteler fırsata geçer. Kayıtlı görünen cari önerilir, seçimi kullanıcı yapar.
- **Potansiyel müşteride vergi bilgisi boş kalabilir** (`contacts`). Yazılan numara yine denetlenir. Boşluk, carinin müşteri olduğu anda, sipariş
  onayında reddedilir (`sales`). Fatura zaten yalnızca müşteriye kesilir.
- **Kapatma nedeni ekranda sorar** (`CloseLostOpportunity`, `RejectLead`). Açık teklif uyarılır, kendiliğinden kapatılmaz.
- **Aday aktarma önce denetler** ve ayrı izin ister (`crm.lead.import`). Kayıtlı aday ya da cariyle eşleşen satır atlanır. Sahibine aday başına değil
  tek özet bildirim gider. Yazılmamış pazarlama rızası verilmemiş sayılır.
- **Sabah işi** (`crm.follow-up-reminders`) sessizlik ve arama süresi aşıldığı gün sahibine bir kez bildirir. Teklif takibini `sales` hatırlatır.

## Sonuçlar

- Liste her açılışta açık kayıtlardan hesaplanır; on binlerce açık kayıtta ölçülmesi gerekir.
- Görüşme geçmişi kaydı açan herkes için aynı hesaba girer, ama aktiviteyi göremeyen kullanıcıya notu gösterilmez.
- Vergi bilgisi olmayan potansiyel müşteride aynı VKN denetimi yapılamaz; ikinci kartı ad, telefon ve e-posta eşleşmesi önler.
- E-posta ve takvim eşitleme, santral bağlantısı, rakip kaydı ve bölgeye göre atama bu dilimde yoktur.

## Değerlendirilen alternatifler

- **Takip tarihini kayda alan olarak yazmak:** aktivite değişince alan eskirdi; iki doğru kaynak olurdu.
- **Adayda vergi numarasını zorunlu tutmak:** ilk görüşmede bilinmez; kullanıcı uydurma numara yazar ya da teklifi dışarıda hazırlar.
- **Teklifi cari açmadan adaya vermek:** teklif, fiyat listesi ve koşulların tümü cariye bağlıdır.
