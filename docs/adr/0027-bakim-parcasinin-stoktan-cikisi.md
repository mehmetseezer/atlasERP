# ADR-0027: Bakım parçasının stoktan çıkışı

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Modül Kitapçığı 27 (Bakım), kabul kriteri 5

## Bağlam

Kitapçık parça için stoktan sevk emri açılmasını (`CreateDeliveryOrder`) söyler. Sevk emri depocunun ayrıca tamamladığı bir
belgedir; teknisyen parçayı taktığında stok düşmemiş, maliyet belli olmamış olurdu. Stok, bakım için zorunlu da değildir.

## Karar

- Parça, stokun üretim için sunduğu `ConsumeMaterials` komutuyla iş emrinden hemen düşer; iade `ReceiveProduction` ile döner.
  Stoktan gelen gerçek maliyet iş emri satırına yazılır.
- Çıkış, parçayı kullanan kişinin izniyle yapılır (`stock.production.post`). Hazır "Bakım teknisyeni" rolü bu izni içerir.
- Stok, ürün, üretim ve sabit kıymet isteğe bağlı bağımlılıktır. Kurulu olmayan modülün alanı ekranda görünmez; stok yoksa parçanın
  adı ve birim maliyeti elle yazılır.

## Sonuçlar

- Hareketler stokta "Üretim hareketleri" listesinde, belge numarası olarak bakım iş emriyle görünür.
- İş emri açılınca parça rezerve edilmez; stok yetmezse kullanım reddedilir ve iş emri "Parça bekliyor" durumuna alınabilir.

## Değerlendirilen alternatifler

- **Sevk emri:** kitapçıktaki yol. Depocu onayı gerektiren şirkete uygundur; bakımda çoğu parça tezgâhın yanındaki depodan alınır.
- **Stokta bakıma özel komut:** üretimdekinin aynısı olurdu.
