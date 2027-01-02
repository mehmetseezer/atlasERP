# ADR-0077: Depolar arası mal yoldayken yolda görünür; fire fişi onayla düşer, emir ve çalışma alanı sıradaki işi söyler

- **Durum:** Öneri
- **Tarih:** 2027-01-02
- **Kaynak:** Modül Kitapçığı 13 (stock), ADR-0043 (adımlı akış), ADR-0070 ve ADR-0072 (satış ve satın almada aynı kalıp), ürün sahibinin isteği (modüllerin gerçek işi yürütmesi)

## Bağlam

Hareket, maliyet, ayırma ve sayım kuralları doğru çalışıyordu, ama deponun günü ekranda yarım kalıyordu. Başka depoya giden mal, kamyon yoldayken
karşı depoda satılabilir görünüyordu; eksik gelen malın kaydı yoktu. Kırılan ya da süresi geçen malı düşmenin ekranı yoktu. Malı eksik sevkte malın
nerede olduğu, ne zaman geleceği yazmıyordu. Bir ürünün depolardaki durumu, bekleyen çıkışları ve gelecek malı ayrı ayrı aranıyordu.

## Karar

- **Depolar arası transfer iki belgedir.** Çıkış doğrulanınca mal karşı deponun `YOLDA` lokasyonuna girer ve o depoda `transit` aşamalı teslim alma
  emri açılır. Aynı lotlar emre ayrılır; mal teslim alınana kadar satılamaz ve "gelecek" sayılır. Eksik gelirse kalan için yeni teslim emri açılır.
  `stock_settings.transit_receipt` kapatılırsa eski tek adımlı davranış sürer.
- **Gelmeyen mal iki yoldan kapanır:** `ReturnFromTransit` gönderen rafa geri yazar; `WriteOffTransit` sayım farkı değeriyle stoktan düşer. Yoldaki emir
  iptal edilmez, yoksa malın nerede olduğu belirsiz kalırdı.
- **Fire ve düzeltme ayrı belgedir** (`stock_adjustments`): kırık, süresi geçmiş ve numune fireye; kayıp ve bulunan sayım farkına gider. Onaya
  gönderilince mal fişe ayrılır. Mal açık bir sevke ayrılmışsa günü en uzak sevkten başlayarak çözülür ve o sevk yeniden mal arar: kırık mal sevk
  edilemez. Ayardaki tutarı aşan fişi açan kişi onaylayamaz.
- **Emir sıradaki işi söyler.** `GetTransferInsights` malın rafını, eksiği, başka depodaki miktarı ve gelecek malı satırda verir. "Buradan iste" kaynağı
  bu emir olan taslak transfer açar; gelen mal önce onu isteyen sevke ayrılır.
- **Stok kartı ürün bazındadır** (`GetStockCard`, `ListStockSummary`): depolar, bekleyen çıkışlar, gelecek mal ve yürüyen bakiyeli ekstre. Carinin emanet
  malı girmez.
- **Depo işleri** bütün giriş ve çıkışları gösterir; seçilen sevkler tek listede raf sırasıyla toplanır. Malı eksik emir toplu toplamaya girmez.
- **Sayımda** incelenen satır yeniden saydırılabilir, sayılmayan satırlara sıfır yazılabilir; kâğıt listede beklenen miktar yazmaz.
- **Raf düzeni** koridor, raf ve göz sayısından tek seferde açılır (`CreateShelfGrid`), etiketleri basılır. Çizgi kodu üreten `code128` bu yüzden
  `@atlas/kernel`'a taşındı.
- **Depo sorumlusu** depo kartında seçilir; yola çıkan mal, geciken emir ve onay bekleyen fiş ona bildirilir.

## Sonuçlar

- Var olan şirketlerde ayar açık gelir: bundan sonraki depolar arası transferleri karşı deponun teslim alması gerekir. Onaylanmış eski emirler açıldıkları
  adım sayısıyla biter.
- Hazır "Depo" rolü `stock.*.*` taşıdığı için yeni izinleri alır. Elle kurulmuş rollere `stock.adjustment.*` ayrıca verilir.
- Aynı tedarikçinin aynı irsaliye numarası ikinci kez girilirse engellenmez, uyarılır: bir irsaliye iki kabulde gelebilir.
- Yoldaki malın değeri gideceği deponundur; maliyet şirket bazındaysa değer değişmez.

## Değerlendirilen alternatifler

- **Yoldaki malı gönderen depoda tutmak:** gönderenin sayımı, çıkmış malı eksik bulurdu.
- **Ayrı "yolda" deposu:** her iki depo çifti için ayrı depo ve kullanıcının seçmesi gerekirdi.
- **Fireyi sayımla düşmek:** gerekçe, onay ve değer kaydı olmazdı; raporda sayım farkından ayrılmazdı.
