# ADR-0065: Kişisel ayarlar: tercih hesapta durur, sayı ve tarih gösterilirken biçimlenir

- **Durum:** Öneri
- **Tarih:** 2026-12-27
- **Kaynak:** ADR-0064 (dil desteği)

## Bağlam

Dil hesapta, tema ve hareket tercihi tarayıcıda duruyordu; bildirim, parola ve API anahtarı sayfaları birbirinden ayrıydı. Sayı ve tarih
biçimi her modülde Türkçe düzenle elle yazılmıştı, bu yüzden ekranı İngilizce kullanan biri de "1.234,56" görüyordu.

## Karar

- **Tek sayfa:** hesap menüsündeki "Ayarlarım". Genel, Bildirimler, Parola ve API anahtarları aynı sayfanın sekmeleridir. Menüde yalnızca
  sık kullanılan tema düğmesi kalır; o da seçimi hesaba yazar.
- **Tercihler:** dil, sayı biçimi, tarih biçimi, tema, hareketli geçişler, listelerdeki satır sayısı. `core_user_preferences` tablosunda
  kullanıcı başına ad ve değer olarak durur; şirkete ve cihaza bağlı değildir. Yeni tercih `PreferenceService` içindeki listeye eklenir.
- **Seçilmeyen biçim dile uyar.** Türkçede 1.234,56 ve 31.12.2026, öteki dillerde 1,234.56 ve 31/12/2026.
- **Biçim gösterirken uygulanır.** Kod `numberLocale()`, `amountText()`, `decimalText()`, `dateText()` ve `dateTimeText()` çağırır (`@atlas/kernel`); Edge'de aynı
  adlar geneldir. Tarayıcı kodu biçimi `atlas-format` etiketinden okur (`packages/ui/js/lib/format.js`): tablo sıralaması, grafik ve takvim de
  ona uyar.
- **Biçimden etkilenmeyenler:** veritabanına yazılan metin (etkinlik, bildirim, fiş açıklaması), müşteriye giden teklif, sipariş ve
  e-belge çıktısı ile e-postası, içe aktarma ve banka dosyaları, JSON API.
  Rapor indirmeleri (CSV) kullanıcının biçimindedir, çünkü dosyayı açan tablo programı da o düzeni bekler.
- **Form girişi değişmez:** virgül de nokta da ondalık ayırıcıdır. Tarih kutusu kullanıcının sırasıyla okunur, YYYY-AA-GG her zaman geçer.
- **Modül Oluşturucu** aynı işlevleri yazar; eksik içe aktarmayı `i18n:mark` ile aynı kod ekler.

## Sonuçlar

- Yeni ekranda `toLocaleString('tr-TR')` ya da elle ters çevrilmiş tarih yazılmaz; yazılırsa o alan kullanıcının seçimini izlemez.
- Saat dilimi kişisel ayar değildir: belge tarihi ve dönem kapanışı işletmenin saatine bağlıdır (`Europe/Istanbul`).
- Oturum açmayan ziyaretçinin dili çerezde durur, biçimi dile uyar.

## Değerlendirilen alternatifler

- **Tercihleri tarayıcıda tutmak:** tablo gerektirmez, ama başka cihazda kaybolur ve sunucunun yazdığı sayıya uygulanamaz.
- **Biçimi yalnızca dile bağlamak:** daha basittir, ama İngilizce ekran kullanıp Türkçe sayı düzeni isteyen kullanıcıyı dışarıda bırakır.
- **Her tercih için ayrı sütun:** yeni tercih her seferinde veri tabanı değişikliği ister.
