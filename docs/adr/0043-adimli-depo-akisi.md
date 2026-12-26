# ADR-0043: Adımlı depo akışı ve stok dönem kilidi

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 13 (Stok) "Kapsam", iş kuralları 9 ve 12

## Bağlam

Depo kartındaki sevk ve kabul adım sayısı ile barkod zorunluluğu ayarları vardı ama akışı değiştirmiyordu. Mal raftan doğrudan
müşteriye çıkıyordu; sevk alanında bekleyen ya da yerleştirilmemiş mal görünmüyordu.

## Karar

- **Adım, aynı emrin aşamasıdır.** Toplama, paketleme ve sevk için ayrı emir açılmaz; transfer `stage` taşır (`picked`, `packed`).
  Satış siparişi tek sevke bağlı kalır, `delivery-done` olayı bir kez yayımlanır.
- **Toplanan mal gerçekten taşınır.** Toplama, malı raftan deponun sevk alanına hareketle götürür. Toplama geri alınınca ya da sevk iptal
  edilince mal geldiği rafa döner.
- **Kabulde sonraki adımlar iç transferdir.** Mal kabul alanına girer ve siparişe göre kabul biter; kontrol ve yerleştirme emirleri bundan
  doğar. Yerleştirilmeyen mal başka sevke ayrılmaz.
- **Adım sayısı emre yazılır.** Depo ayarı değişince süren emir etkilenmez.
- **Bulunamayan miktar için yeni emir açılır**, kısmi sevkteki kuralla aynıdır.
- **Dönem kilidi maliyet kapanışından ayrıdır.** Kapanış değerlemeyi yazar ve geri alınmaz; kilit yalnızca hareketi durdurur, son kilit açılabilir.

## Sonuçlar

- Tek adımlı depoda hiçbir şey değişmez.
- Sevk alanındaki mal stokta görünür ve değerlemeye girer.
- Dalga toplama bu yapının üstüne eklenebilir: toplama listesi zaten emirlerden bağımsız bir sorgudur.

## Değerlendirilen alternatifler

- **Her adım için ayrı transfer emri:** sipariş, e-İrsaliye ve kalite denetimi zincirin hangi halkasına bağlanacağını bilmek zorunda kalırdı.
- **Hareketsiz aşama işareti:** mal sevk alanındayken stok ekranı onu hâlâ rafta gösterirdi.
