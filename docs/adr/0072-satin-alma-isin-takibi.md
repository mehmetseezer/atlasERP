# ADR-0072: Satın alma siparişi sıradaki işi söyler; satın alınacaklar listesi, tedarikçi teyidi ve kalem bazında kazanan

- **Durum:** Öneri
- **Tarih:** 2027-01-01
- **Kaynak:** Modül Kitapçığı 15 (purchase), ADR-0070 (satışta aynı kalıp), ürün sahibinin isteği (modüllerin gerçek işi yürütmesi)

## Bağlam

Fiyat sırası, kısmi kabul, üçlü eşleştirme ve iade kuralları doğru çalışıyordu, ama satın almacının günü ekranda yarım kalıyordu. Onaylı sipariş
tedarikçiye sistemden gidemiyor, tedarikçinin verdiği gün yazılamıyordu. Talepler tek tek siparişe dönüyordu. Stok, son alış fiyatı, daha ucuz
tedarikçi ve tedarikçiye borç siparişin yanında görünmüyordu. Geciken teslim kimseye haber verilmiyordu.

## Karar

- **İletme ve teyit durum değil, işarettir.** `EmailPurchaseOrder` ya da `MarkPurchaseOrderSent` `sent_at` yazar, `AcknowledgePurchaseOrder`
  `acknowledged_at` ve `promised_date` yazar. Sipariş `confirmed` kalır; kabul ve fatura bu işaretleri beklemez. Mal gelmeye başladıysa teyit aranmaz.
- **Beklenen gün ile söz verilen gün ayrıdır.** `expected_date` bizim istediğimiz gündür ve tedarikçi puanı ona göre ölçülür; yoksa her erteleme
  puanı düzeltirdi. Gecikme, depodaki emir ve gelecek mal hesabı söz verilen günü kullanır.
- **Onaylı ihtiyaç tek listede toplanır.** `ListRequisitionPool` siparişe dönmemiş satırları, tedarikçi teklifleriyle birlikte ihtiyaç gününe göre
  sıralar. `OrderPoolLines` tedarikçi ve depo başına bir taslak açar, aynı ürünü tek satırda toplar. Talep ekranındaki aktarma aynı kodu kullanır.
- **Talep bağı kopmaz.** Sipariş ya da teklif isteği satırları yeniden yazılınca talep satırı yeni satıra taşınır; satır silinirse talep yeniden açılır.
  Önceden bağ eski satırda kalıyor, talep sahipsiz kalıyordu.
- **Teklif isteği kalem kalem sonuçlanır.** Her kazanan tedarikçi için bir sipariş açılır ve siparişler `rfq_id` ile bulunur. Tek kazanan varsa
  `winner_bid_id` dolar, bölündüyse boş kalır.
- **Karar bilgisi siparişin yanındadır:** tedarikçiye borç, açık ve geciken siparişler, zamanında teslim (`GetSupplierCard`); satırda stok, yoldaki mal,
  son alış ve daha ucuz tedarikçi (`GetPurchaseLineInsights`). Başka modülün verisi o modülün izniyle okunur; izin yoksa alan boş kalır.
- **Hazır "Satın alma uzmanı" rolü** `finance.balance.read` ve `stock.transfer.read` iznini de alır; cari ekstresini görmez.
- **Hatırlatma tarihe tam uyan kayda gider:** teslim günü dün geçen, teyit süresi bugün dolan sipariş, son günü gelen teklif isteği, 30 gün sonra bitecek
  sözleşme. Böylece her konu bir kez bildirilir.

## Sonuçlar

- Var olan kurulumlarda roller kendiliğinden değişmez; hazır rol yöneticinin ekranından güncellenir.
- Zamanlanmış iş bir gün çalışmazsa o günün hatırlatması gitmez; konu çalışma alanında görünmeye devam eder.
- Onaylanmış siparişte miktar değişmez: mal kabul emrini ve onay kuralını da etkiler, ayrı bir karardır. Şimdilik sipariş iptal edilip kopyası açılır.
- Tedarikçi fiyatı satın alma birimindedir; başka birimdeki satır başka tedarikçiyle karşılaştırılmaz ve fiyat listesine yazılmaz.

## Değerlendirilen alternatifler

- **`sent` ve `acknowledged` durumları eklemek:** durumu okuyan stok, finans ve raporları değiştirirdi; teyit vermeyen tedarikçinin malı da geliyor.
- **Ertelemeyi `expected_date` üzerine yazmak:** tedarikçinin gecikmesi kayıttan silinirdi.
- **Talepleri kendiliğinden siparişe çevirmek:** tedarikçi ve zaman seçimi alıcının işidir; liste seçimi hazırlar, kararı almaz.
