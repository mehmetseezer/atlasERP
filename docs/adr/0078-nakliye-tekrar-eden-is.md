# ADR-0078: Hat fiyatları, düzenli işler ve imzalı irsaliye

- **Durum:** Öneri
- **Tarih:** 2027-01-02
- **Kaynak:** Modül Kitapçığı, `logistics`

## Bağlam

Müşteriyle hat başına fiyat anlaşılır, aynı iş haftanın belli günlerinde tekrarlanır ve çoğu müşteri imzalı irsaliyeyi görmeden faturayı kabul etmez. Bunlar elle yapılınca fiyat yanlış yazılıyor, iş unutuluyor, fatura geri dönüyor.

## Karar

1. Hat fiyatı ayrı kayıttır; iş açılırken tutar işe kopyalanır. Fiyat sonradan değişince açılmış iş değişmez.
2. Yerler serbest metindir, il ve ilçe parçalarıyla eşleşir. Ayrı bir yer listesi kurulmaz.
3. Düzenli iş ayrı bir şablon tutmaz, var olan bir işi örnek alır. Örnek iş değişince sonraki işler yeni hâliyle açılır.
4. Açılan son gün kayıtta tutulur; silinen iş geri gelmez, sunucu kapalı kaldıysa geçmiş gün açılmaz.
5. İrsaliye şartı ayardır ve kapalı gelir. Şart açıkken fatura süresi (VUK 231/5, yedi gün) geçebilir; ekranda uyarılır.

## Sonuçlar

- Günlerden biri, açılmış bir günden önceye sonradan eklenirse o hafta açılmaz.
- Resmî tatilde açılan iş elle iptal edilir.

## Değerlendirilen alternatifler

- **Fiyatı faturada hesaplamak:** kâr iş sürerken görünmezdi.
- **Açık işleri silip yeniden üretmek:** elle yapılan değişiklikler kaybolurdu.
