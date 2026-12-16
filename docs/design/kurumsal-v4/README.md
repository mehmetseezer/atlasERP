# Atlas Kurumsal v4 (önerilen)

Durum: **Öneri, onay bekliyor.** v3'ün Fluent 2 kurallarını korur; kabuk ve davranışlar Mehmet'in geri bildirimine göre değişti.

## v3'ten farklar

| Konu | Karar | Neden |
| --- | --- | --- |
| Üst çubuk | Açık nötr (beyaz, ince alt çizgi). Alternatifler `compare.html` içinde: marka mavisi, grafit, koyu lacivert (`?hdr=brand|graphite|navy`) | Güncel Fluent 2 kabuğu nötr; marka rengi yalnızca eylem ve seçili durumda |
| Genel arama ve Ctrl+K | Kaldırıldı | Ürün kararı |
| Modül değiştirme | Kenar menünün üstünde modül seçici; tıklayınca 12 modüllük panel açılır, menü seçilen modülün içeriğine döner | D365 benzeri, ikon rayından daha açıklayıcı |
| Tablo hızlı filtresi | Tek kolona bağlı, "ile başlar" eşleşmesi (`Sipariş no ▾ · ile başlar · SO-2026-01`) | Önek araması indeks kullanır; tüm kolonlarda "içinde geçen" araması tablo taraması yapar |
| Yeni kayıt | Tam sayfa, kayıt ekranının "yeni" hâli: Kaydet, Kaydet ve yeni, Vazgeç; numara kayıtta verilir | Modal ve yan panel kullanılmaz; düzen kayıt ekranıyla aynı kalır |
| Modal | Yalnızca kısa onaylar (silme, iptal) | Akışı bölmemek için |

## Ekranlar

`screens/`: sipariş listesi, açık modül seçici, yeni sipariş (tam sayfa), sipariş kaydı, koyu tema liste (açık "Sevk et" menüsüyle), üst çubuk renk karşılaştırması.

## Kaynağı açmak

`index.html?s=list|modules|create|record|ws` (koyu tema `&dark=1`, açık menü `&menu=1`, üst çubuk rengi `&hdr=brand|graphite|navy`). Önce bu klasörde:

```
npm i --no-save @fontsource/source-sans-3 @fontsource/source-code-pro @tabler/icons-webfont
```
