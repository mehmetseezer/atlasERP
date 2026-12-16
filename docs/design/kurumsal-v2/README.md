# Atlas Kurumsal v2 (önerilen)

Durum: **Öneri, onay bekliyor.** `../kurumsal` taslağının üzerine kurulur; renk ve font aynı, şu farklarla:

1. **İki katmanlı gezinme:** koyu lacivert modül rayı (56 px) ve yanında seçili modülün menüsü (çalışma alanları, siparişler, ana veriler, raporlar, kurulum). Menüde arama ve sık kullanılan yıldızı var.
2. **Etiketli işlem kümeleri:** işlem çubuğundaki düğmeler Kayıt, Onay, Süreç ve Çıktı başlıkları altında gruplanır.
3. **Kayıt kimlik bandı:** numara, durum, süreç adımları ve dört temel rakam tek bantta. Soldaki renkli şerit, kaydın durum rengini gösterir.
4. **Sekmeli bağlam paneli:** Bilgi, Etkinlik ve Ekler sekmeleri.
5. **Ctrl+K komut paleti:** kapsam seçimiyle (Tümü, Kayıtlar, Sayfalar, Komutlar, Raporlar).
6. **Yoğunluk seçimi:** Kompakt veya Rahat.

## Erişilebilirlik düzeltmeleri

- Soluk yazı rengi `#636b77` oldu: beyazda 5,4:1, gri zeminde 4,9:1 (WCAG AA geçer). Koyu temada `#8b94a1`: 5,3 ile 6,1:1 arası.
- Bakır yalnızca metin dışı öğelerde kullanılır (çizgi, işaret, ilerleme çubuğu).
- Klavye odağı: 2 px ana renk çerçeve, 2 px boşluk.

## Kaynağı açmak

`index.html?s=ws|list|record|palette|mobile` (koyu tema için `&dark=1`). Önce bu klasörde:

```
npm i --no-save @fontsource/source-sans-3 @fontsource/source-code-pro @tabler/icons-webfont
```
