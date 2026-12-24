# ADR-0014: Tasarlanan sayfaların saklanması

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-24
- **Kaynak:** Mimari Kitapçığı v2.1 Bölüm 14.4; Modül Kitapçığı 02 · Module builder

## Bağlam

İki kitapçık sürükle-bırak sayfanın nerede duracağını farklı anlatır. Mimari Kitapçık 14.4 sayfa ağacının ilgili
modülün tablosuna, komutla yazılacağını söyler. Modül Kitapçığı ise builder'ın çıktısının depoya commit edilen kaynak
kod olduğunu ve çalışma zamanında son kullanıcının tasarım yapmadığını söyler.

## Karar

- Sayfa ağacı modülün kaynak kodundadır: `addons/<modül>/builder/pages/<sayfa>.json`. Builder bundan sorguyu, rotayı,
  menüyü, izni ve sayfanın tanımını üretir.
- Tuval ve üretilen sayfa aynı `buildPage` işlevini ve `ui::page/nodes` görünümünü kullanır (14.4'ün tek çizim yolu kuralı).
- Veri yalnızca sorgu yolundan okunur. Sayfanın izni ve her kaynağın kendi izni ayrı ayrı denetlenir.

## Sonuçlar

- Sayfa gözden geçirilir, test edilir ve her kuruluma aynı gider (ADR-0013); yeni sayfa yeni sürüm ister.
- Canlı sistemde yetkili kullanıcının sayfa tasarlaması kapsam dışıdır. Gerekirse aynı ağaç bir tabloda saklanıp aynı
  görünümle çizilebilir; değişecek kısım yalnızca kayıt yoludur.

## Değerlendirilen alternatifler

- **Modülün tablosunda (14.4):** canlıda tasarım sağlar; tasarım o kurulumda kalır, sürümle taşınmaz ve denetlenmez.
