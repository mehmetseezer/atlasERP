# ADR-0075: Nakliyeci faturası sefere eşleşir, satın alma siparişine dönüşmez

- **Durum:** Öneri
- **Tarih:** 2027-01-01
- **Kaynak:** Modül Kitapçığı, `logistics`, `finance`, `accounting`, `purchase`

## Bağlam

Piyasadan bulunan araç işi bitirip faturasını kesince satın alma, finans ve muhasebe bunu görmelidir (ADR-0073). Seferden alış faturası taslağı açılıyordu, ama sefer faturanın numarasını ve gerçek tutarını öğrenmiyordu. Nakliyecinin kendi kestiği fatura sefere bağlanamıyordu.

Dynamics 365'te navlun satın alma siparişi olmaz: yük onaylanınca beklenen navlun oluşur, nakliyecinin faturası onunla elle ya da otomatik eşleştirilir, fark nedeniyle birlikte kaydedilir ve fatura borç hesaplarına geçer ([Microsoft Learn](https://learn.microsoft.com/en-us/dynamics365/supply-chain/transportation/reconcile-freight-transportation-management)).

## Karar

1. Navlun için satın alma siparişi açılmaz. Beklenen tutar seferdedir, fatura finanstadır; aralarındaki bağ `logistics_trip_bills` tablosundadır.
2. Nakliye, finansın olaylarını dinler. Fatura kesinleşince maliyet gerçek tutardan hesaplanır; silme, iptal ve iade bağı geri alır. `finance` nakliyeyi bilmez.
3. Nakliyecinin kestiği fatura, tutarı seferlere bölünerek bağlanır. Başka kayıttan açılmış fatura (sipariş, filo, proje) bağlanamaz.
4. Alış satırına "hizmet üretim maliyeti" (`service_cost`) hesap rolü eklenir; varsayılan hesabı 740'tır (7/B: 793). Seferden açılan fatura bu rolle gelir. Elle girilen faturada rolü kullanıcı seçer.
5. Satın alma raporuna "siparişsiz alımlar" eklenir: siparişten gelmeyen kesinleşmiş alış faturaları tedarikçiye göre toplanır. Genel bir bölümdür; `purchase` nakliyeyi bilmez.
6. Satın alma uzmanı, Finans uzmanı ve Muhasebeci hazır rolleri seferi görür. Değişiklik yalnızca sonradan kurulan rollerde geçerlidir.

## Sonuçlar

- Tutar farkının nedeni ayrıca kaydedilmez; fark ekranda ve bildirimde görünür, maliyete yansır.
- Yabancı para birimli gelen fatura elle bağlanamaz.
- 740 hesabının yansıtma kaydı (741, 622) otomatik yapılmaz; hesabı şirketin mali müşaviri onaylamalıdır.
