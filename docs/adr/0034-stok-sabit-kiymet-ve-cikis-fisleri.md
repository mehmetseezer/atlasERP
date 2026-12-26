# ADR-0034: Stok, sabit kıymet ve çıkış hesabı muhasebe fişleri

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 17 (Genel muhasebe) iş kuralları 4–7; 13 (Stok) iş kuralı 9; 21 (Sabit kıymetler) iş kuralları 6 ve 7; 23 (Bordro) iş kuralı 8

## Bağlam

Fatura, tahsilat, çek/senet ve bordro fiş üretiyordu; satılan malın maliyeti, sayım farkı, fire, üretim, amortisman, elden çıkarma ve
kıdem/ihbar üretmiyordu. Bu yüzden mizandan kâr okunamıyordu. Kitapçık hesapları verir; alışta 153'ü faturanın mı stokun mu yazacağını, satışın
sabit kıymet faturasıyla nasıl birleşeceğini ve maliyet düzeltmesinin yerini açık bırakır.

## Karar

- **Aynı yol.** Muhasebe `stock.valuation-posted.v1`, `assets.depreciation-posted.v1`, `assets.disposed.v1`,
  `payroll.termination-calculated.v1` ve `payroll.termination-reversed.v1` olaylarını dinler. `stock` ve `assets` isteğe bağlı bağımlılıktır.
- **Satın alınan malı fatura muhasebeleştirir.** Tedarikçiden giriş ve tedarikçiye iade stok fişi üretmez; olay gerekçesiyle "kapsam dışı"
  görünür. Stok fişleri malın sonraki hareketleridir:

| Hareket | Borç | Alacak |
| --- | --- | --- |
| Satış çıkışı (müşteri iadesi tersi) | 621 | 153 |
| Sayım fazlası / noksanı | 153 / 197 | 397 / 153 |
| Fire ve hurda | 659 | 153 |
| Üretime malzeme çıkışı (7/A) | 710 ve 151 | 153 ve 711 |
| Üretime malzeme çıkışı (7/B) | 790 ve 151 | 153 ve 799 |
| Üretimden giriş | 153 | 151 |
| Alış fiyat farkının çıkmış mala düşen payı | 621 | 153 |
| Üretim maliyet düzeltmesi (stokta kalan / çıkmış) | 153 / 621 | 151 |

- **Stok hesabı tek roldür.** Alış faturasının "ticari mal" rolü stok hareketlerinde de kullanılır; mal hangi hesaba girdiyse oradan çıkar.
  İlk madde (150) ve mamul (152) için ürün kategorisine bağlı kural eklenir; maliyet, fire ve sayım rollerine de kategori koşulu verilebilir (620).
- **Kıymetin hesabı sınıfından gelir.** Sınıftaki serbest metin "Muhasebe hesap grubu" seçim listesi oldu (250–256, 260, 264, 267). Birikmiş
  amortisman maddi kıymette 257, maddi olmayanda 268'dir. Gider hesabı masraf merkezinin türünden gelir: 770, 760, 730, 740; 7/B'de 796.
- **Amortisman fişi ayın son günündedir.** Elden çıkarılan kıymetin son amortismanı ayrı fiştir.
- **Sabit kıymet satışında fatura bedeli 679'a alacak yazar, elden çıkarma fişi bu alacağı kapatır.** Net defter değeriyle bedelin farkı kârsa
  679, zararsa 689'dur. Hurda ve kayıpta net değerin tamamı 689'dur.
- **Çıkış hesabı bordroyla aynı rolleri kullanır.** Kıdem, ihbar, izin ücreti ve işveren primi masraf merkezinin giderine; net 335, vergiler
  360, primler 361'e. Tarih son çalışma günüdür. Kesinleşmiş hesap geri alınabilir; ters fişi aynı güne yazılır.
- **Dönem kilidi stokta ve sabit kıymette de geçerlidir:** `stock.can-move-on-date` ve `assets.can-post-on-date`. Sonradan gelen fiyat farkının
  stok düzeltmesi durdurulmaz; dönem kilitliyse olay "eşlenemeyen" olur.
- **Eksi stok kapanırken doğan maliyet farkının işareti düzeltildi.** Değerlemede "artı, stok değeri arttı" kuralına uymuyordu.

## Sonuçlar

- Bu sürümden önceki hareketler geriye dönük fiş üretmez. Açılış fişindeki stok ve sabit kıymet bakiyesi elle girilir.
- Faturası gelmemiş mal kabulü deftere yazılmaz. Mal faturadan önce satılırsa stok hesabı fatura gelene kadar eksik kalır.
- Faturasız mal kabulü (devir, bedelsiz) ve tedarikçiye iadede fatura bedeli ile stok maliyeti arasındaki fark elle düzeltilir.
- Mamul, işçilik ve genel üretim payı dahil maliyetle girer; 151'e yalnızca malzeme aktarılır. 720 ve 730'un 151'e yansıtılması dağıtım
  şablonları gelene kadar elle fiştir. Ay sonunda 710/711 kapanışı da elledir.
- Sabit kıymet alışının hesabını şirket tanımlar; fatura satırı sınıfı bilmez.
- Kıdem karşılığı (472) ve ayrılan personelin karşılığının gidere aktarımı ADR-0052'dedir.

## Değerlendirilen alternatifler

- **Mal kabulünde ara hesap (faturası beklenen mal):** daha doğru, ama her alışa ikinci fiş ekler ve mevcut fatura fişini değiştirir. İhtiyaç
  doğarsa ayrı karar olur.
- **Stok için ayrı hesap rolü:** kategori kuralı iki yerde tutulur, biri unutulunca mal 150'ye girip 153'ten çıkardı.
- **Satış kârını faturada hesaplamak:** finans kıymetin net değerini bilmez.
