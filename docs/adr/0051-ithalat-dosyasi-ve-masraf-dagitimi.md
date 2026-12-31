# ADR-0051: İthalat dosyası ve alış masrafının maliyete dağıtılması

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 13 (Stok) ve 15 (Satın alma)

## Bağlam

Navlun, gümrük vergisi ve sigorta malın maliyetidir, ama faturaları mal kabulünden sonra ve başka tedarikçiden gelir. Stok maliyeti yalnızca
sipariş ve fatura fiyatını biliyordu.

## Karar

- **Masraf ithalat dosyasında toplanır.** Dosya satın almanındır; bir ya da daha çok siparişin stoka kabul edilmiş malını ve masraflarını taşır.
- **Dağıtım mal bedeline, miktara ya da ağırlığa göredir.** Payların toplamı her zaman masrafa eşittir.
- **Stok maliyeti stok modülünün komutuyla değişir** (`AddReceiptCost`). Eldeki malın payı stok değerine, çıkmış malın payı satılan malın
  maliyetine yazılır. Maliyet düzeltmeleri toplanır; sonradan gelen fiyat farkı masraf payını silmez.
- **Muhasebede kaynak 157'dir** (`stock_landed_cost`). Masraf faturası 157'ye yazılır, dağıtım 157'den stoka aktarır. İlk seçilen 159 cari
  bazında izlenir; dağıtım fişinin carisi olmadığı için fiş kesilemiyordu.
- **Dağıtım geri alınabilir.** Aynı kabulün aynı miktarı iki dosyaya giremez.

## Sonuçlar

- Masraf hizmetlerinin ürün kategorisine "Alış (hizmet)" rolü için 157 kuralı eklenmelidir; eklenmezse fatura gidere yazılır ve 157 alacak kalır.
- Fiyatı da değişmiş malda masraf payı fiyat farkına eklenir; ikisi birbirini ezmez.

## Değerlendirilen alternatifler

- **Masrafı siparişe satır olarak eklemek:** masraf faturası başka tedarikçidendir ve birden çok siparişi kapsar.
