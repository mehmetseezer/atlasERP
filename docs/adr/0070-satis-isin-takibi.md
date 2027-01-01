# ADR-0070: Satış belgesi sıradaki işi söyler; onaya gönderme, teslim sözü ve teklif takibi

- **Durum:** Öneri
- **Tarih:** 2026-12-31
- **Kaynak:** Modül Kitapçığı 14 (sales), ADR-0068 (sıradaki iş), ürün sahibinin isteği (modüllerin gerçek işi yürütmesi)

## Bağlam

Fiyat, kredi, kısmi sevk ve fatura kuralları doğru çalışıyordu, ama ekranlar satışçının gününü yürütmüyordu. Onay yetkisi olmayan temsilcinin
taslağı kimsenin listesine düşmüyordu. Stok, müşterinin borcu ve son verdiği fiyat başka modüllerdeydi. Gönderilen teklifin takibi, müşteriye söz
verilen teslim günü ve siparişten doğan sevk ile faturanın sonucu görünmüyordu.

## Karar

- **Onaya gönderme durum değil, işarettir.** `SubmitSalesOrder` taslağa `submitted_at` yazar; sipariş yöneticinin çalışma alanına düşer, ekip lideri
  bildirim alır. Yönetici onaylar ya da `SendBackSalesOrder` ile gerekçesiyle geri verir. Onay kuralı (`pending_approval`) ve kredi blokesi
  değişmez, ikisi de onayda çalışır. Taslak onaylanana kadar düzenlenebilir.
- **Sipariş ve teklif sıradaki işi söyler.** Aşamalar ve konular `domain/progress.ts` kurallarından gelir; metni, bağlantısı ve düğmesi
  `presentation/http/signals.ts`'tedir. Çalışma alanı aynı konuları bütün belgeler için gösterir.
- **Satışçının gereken bilgisi belgenin yanındadır:** müşterinin borcu, vadesi geçeni ve kalan limiti (`GetCustomerCard`), satırın stoğu, yoldaki mal ve
  müşteriye son satış fiyatı (`GetLineInsights`), siparişten doğan sevk, fatura ve iadeler (`GetOrderDocuments`). Başka modülün verisi o modülün
  izniyle okunur; izin ya da modül yoksa alan boş kalır, sayfa açılır.
- **Bakiye izni ekstreden ayrıdır.** `finance.balance.read` yalnızca bakiye ve vadesi geçen tutarı gösterir. Hazır "Satış temsilcisi" rolü bunu ve
  `stock.transfer.read` iznini alır, ekstreyi görmez.
- **Söz verilen tarih istenen tarihin önüne geçer.** `SetOrderPromiseDate` açık sevk emrinin gününü de değiştirir (`stock` komutu
  `RescheduleTransferBySource`). Geçerli günü geçen ve tamamı sevk edilmemiş sipariş gecikmiştir.
- **Gönderilen teklifin takip günü vardır.** Gün ayardaki süreden hesaplanır (varsayılan üç gün) ve görüşme notuyla ilerler. `sales.reminders` işi her sabah takip gününü,
  süresinin dolmasına üç gün kalan teklifi ve teslim günü geçen siparişi temsilciye bir kez bildirir.
- **Siparişe çevirme ayrı bir sayfadır:** müşterinin sipariş numarası ve istediği teslim günü sorulur, opsiyonel satırlar seçilir. Kazanıldı işaretlenmiş ama
  siparişi açılmamış teklif de çevrilir; bir tekliften ikinci sipariş açılmaz.
- **Satır tabloda düzeltilir.** Kaydet düğmesi başlığı, satırları ve yeni satırı birlikte yazar. Belge o sırada başkası tarafından
  değiştirildiyse kayıt reddedilir.
- **Kopya güncel fiyatla açılır.** `CopySalesDocument` satılmayan ürünü almaz ve adını etkinliğe yazar; listede fiyatı olmayan ürün eski fiyatını korur.
- **Faturalanacaklar tek listededir;** seçilen her siparişin taslağı kendi işleminde açılır, birinin hatası öbürlerini durdurmaz.
- **Temsilcisi seçilmeyen belge açanındır** (carinin temsilcisi yoksa): sahipsiz belge takip edilemez.

## Sonuçlar

- Var olan kurulumlarda roller kendiliğinden değişmez. Hazır rol yöneticinin ekranından güncellenmezse temsilci stoğu ve borcu görmez.
- Onaylanmış siparişte miktar değişmez: sevk emrini ve üretimi de etkiler, ayrı bir karardır. Şimdilik sipariş iptal edilip kopyası açılır.
- Yeni konu eklemek için kural `progress.ts`'e, metni `signals.ts`'e yazılır; TypeScript eksik metni derlemede yakalar.
- Kazanma oranında süresi dolan teklif kazanılmamış sayılır; yenilenen sürümler sayılmaz.

## Değerlendirilen alternatifler

- **`submitted` durumu eklemek:** durum makinesini, onay motorunu ve durumu okuyan modülleri değiştirirdi; taslağın kuralları ise aynı kalıyor.
- **Temsilciye onay yetkisi vermek:** iskonto ve kredi kararı temsilcide kalırdı, görev ayrılığı bozulurdu.
- **Takip için `crm` etkinliği açmak:** `crm` kurulu olmayabilir; teklifin takibi satışın kendi işidir.
