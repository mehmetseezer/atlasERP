# ADR-0053: Sabit kıymette değer artışı, yeniden değerleme, transfer ve sayım

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 22 (Sabit kıymetler); VUK 320, mükerrer 298/Ç, 537 sıra no.lu VUK Genel Tebliği

## Bağlam

Kart alındığı günkü bedelle kalıyordu. Kıst amortisman, değer artışı ve yeniden değerleme elle hesaplanıyor; kıymetin yeri ve sorumlusu
geçmişsiz değişiyordu.

## Karar

- **Kesinleşmiş amortisman değişmez.** Değer artışı ve yeniden değerleme bedeli değiştirir, plan kalan ömre yeniden yayılır.
- **Kıst amortismanda yazılmayan ayların payı ömrün son yılına eklenir.** Binek otomobilde kıst zorunludur.
- **Yeniden değerleme oranını kullanıcı girer.** Bedel ve birikmiş amortisman aynı oranla artar, net fark 522'ye yazılır. Arazi, arsa ve
  yıl içinde alınan kıymet girmez.
- **Her değişiklik kartın olayıdır** (`assets_events`): önceki ve sonraki değer, yer, sorumlu ve masraf merkezi.
- **Transfer ve sayım belgedir.** Sayım başlarken beklenen liste sabitlenir; etiket okutulur, beklenmeyen kıymet için transfer açılır.

## Sonuçlar

- Kesinleşmiş yeniden değerleme geri alınmaz; taslakta her kıymetin farkı görülür.
- Sayımda bulunamayan kıymet kendiliğinden düşülmez; elden çıkarma belgesi açılır.

## Değerlendirilen alternatifler

- **Oranı ürünle dağıtmak:** oran her yıl tebliğle ilan edilir ve güncellenmeden kalan değer sessizce yanlış hesap yapar.
