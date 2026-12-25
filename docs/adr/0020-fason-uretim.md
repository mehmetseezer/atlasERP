# ADR-0020: Fason operasyon, fasoncu lokasyonu ve stok üzerinden hizmet siparişi

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Modül Kitapçığı manufacturing ("Fason üretim"), purchase 15.7, 01-katalog bağımlılık tablosu; D365 "Manage subcontracting work in production"

## Bağlam

Kitapçık fason hizmeti "purchase üzerinden, stock rotası ile" ister; purchase bölümü ise manufacturing'in purchase'a
bağımlı olmadığını söyler. Fasoncudaki malzeme hâlâ şirketin malıdır.

## Karar

- D365'teki gibi fason, tedarikçiye bağlı bir iş merkezidir; rota adımı bir hizmet ürünü taşır. Fasonluk ayrı bir işaret değildir,
  iş merkezinden gelir. `contacts` zorunlu bağımlılık olur
  (fasoncu bir caridir; purchase ve sales zaten onu ister).
- Malzeme satış değil yer değişikliğidir: sevk emri, depodaki **fasoncu lokasyonuna** gider (`stock_locations.partner_id`).
  Stok değeri değişmez; bu lokasyon kullanılabilir miktara ve ihtiyaç planlamasının eldekine girmez. Tüketim buradan yapılır.
- Hizmet siparişi: manufacturing stoka komut verir, stok `stock.subcontract-changed.v1` yayımlar, purchase taslak sipariş açar.
  Olay o anki toplam durumu taşır; tekrar gelmesi zararsızdır. Fiyat geri yönde `stock.subcontract-service` katkısıyla okunur
  (`stock.expected-supply` ile aynı kalıp). Sipariş D365'teki gibi iş emri serbest bırakılınca açılır.
- Fason hizmet satırı sipariş onayında değil, fasondan teslim alınınca kabul edilir; faturalanabilir miktar buradan doğar.
- Maliyet: sipariş birim fiyatı × teslim alınan miktar; iş emrinde ayrı kalemdir, genel üretim gideri payı almaz.

## Sonuçlar

- purchase kurulu değilse fason yine çalışır; hizmet siparişi ve maliyeti olmaz.
- Önceki operasyonun çıktısı (WIP) stokta olmadığı için sevk emrinde görünmez; irsaliyede görünmesi gerekiyorsa ara ürün ayrı reçeteyle yarı mamul yapılır (D365'te de böyledir).
- Fason faturası siparişten farklı fiyatla gelirse kapanmış iş emrinin maliyeti değişmez; fark satın almanın eşleştirme ekranında görünür.

## Değerlendirilen alternatifler

- **manufacturing → purchase opsiyonel bağımlılığı:** daha az kod; kitapçığın bağımlılık kuralını bozar.
- **Fasoncu başına ayrı depo (D365 vendor warehouse):** depo bazlı maliyeti ve depo listelerini kirletir.
