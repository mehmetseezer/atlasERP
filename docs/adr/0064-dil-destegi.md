# ADR-0064: Dil desteği: kaynak metin anahtardır, çeviriler modülün yanında durur

- **Durum:** Öneri
- **Tarih:** 2026-12-27
- **Kaynak:** ADR-0059 (hazır programlar), ADR-0062 (tanıtım turu), README "Module builder"

## Bağlam

Çekirdek, 20'den fazla modül ve Modül Oluşturucu'nun ürettiği kod bütün metinlerini Türkçe olarak doğrudan yazıyordu; yaklaşık 13.500
farklı metin vardı. Her metne elle anahtar vermek (`sales.order.title`) ekranları okunmaz yapar, üretilen kodu ağırlaştırır ve yeni ekran
yazan herkesin iki dosyayı birden düzenlemesini isterdi.

## Karar

- **Anahtar, Türkçe metnin kendisidir** (gettext yaklaşımı). Çevirisi olmayan metin Türkçe görünür; boş ekran ya da anahtar adı görünmez.
- **Dil dosyaları düz JSON'dur.** Ortak metinler `packages/ui/i18n/<dil>.json`, modülünkiler `addons/<modül>/i18n/<dil>.json`. Çekirdeğin ya
  da en az üç modülün kullandığı metin ortaktır ve önceliklidir. Modül kapanınca metinleri de gider.
- **Şablonda ek yazım yoktur.** Edge şablonu Türkçe yazılır; derlenirken metinler çeviriye bağlanır (`template_text.js`). Çevrilmeyecek
  bölüm `translate="no"` ile işaretlenir.
- **TypeScript ve tarayıcı kodunda** metin `__('…', { ad })` ile yazılır. Modül düzeyindeki etiket tabloları `translated({…})` ile sarılır ve her
  okunuşta isteğin dilinde döner. Bu tablo modül yüklenirken `...` ile açılırsa dil o anda donar; istek içinde açılmalıdır.
- **Saklanan metin Türkçe kalır** (`sourceText`): etkinlik kaydı, bildirim ve onay başlığı veritabanında tek dildedir, okuyanın dilinde
  gösterilir (`translateStored`). Böylece aynı kaydı iki kişi iki dilde görebilir.
- **Dil sırası:** kullanıcının seçimi, `atlas_locale` çerezi, `ATLAS_DEFAULT_LOCALE`, Türkçe. JSON API `Accept-Language` başlığına bakar.
- **Komutlar düzeni korur.** `i18n:sync` dil dosyalarını koddaki metinlere eşitler, `--locale de` yeni dil açar; `i18n:mark` koddaki metinleri
  bağlar; `i18n:check` bağlanmamış metni, eksik çeviriyi ve uyuşmayan yer tutucuyu bildirir, `npm run verify` içindedir.
- **Modül Oluşturucu aynı yapıyı üretir.** Üretilen kod `__` ile yazılır, dil dosyası her değişiklikte güncellenir. "Çeviriler" ekranında kayıt ve
  alan adları çevrilince "Yeni … kaydı aç" gibi türeyen cümleler cümle kitabından (`packages/cli/i18n/<dil>.json`) dolar; elle yazılan
  çeviriye dokunulmaz.

## Sonuçlar

- Türkçe metni değiştirmek anahtarı değiştirir: `i18n:sync` eskisini siler, yeni metnin yeniden çevrilmesi gerekir.
- Aynı Türkçe metin bütün ekranlarda aynı çeviriyi alır. Ayrım gerekirse Türkçe metin ayrıştırılır.
- Kurulumla gelen kayıtların adları (rol, ölçü birimi, vergi, ödeme koşulu, ülke) kullanıcının değiştirebildiği veridir; çevrilmez.
- Sayı ve tarih biçimi bölge ayarına bağlıdır, dil seçimiyle birlikte değişmez.
- Yeni dil açmak kod değişikliği istemez; dosyaları doldurmak yeterlidir. Sağdan sola yazılan diller için arayüz ayrıca ele alınmalıdır.

## Değerlendirilen alternatifler

- **Anahtarlı sözlük (`sales.order.title`):** Türkçe metin değişince çeviri kaybolmaz, ama binlerce anahtar adı gerekir ve şablon okunmaz olur.
- **Hazır kütüphane (i18next, @adonisjs/i18n):** ikisi de anahtar ister; saklanan metni kalıbından geri çevirme ve şablonu derlerken bağlama
  yine yazılacaktı. Çekirdek bunun için yaklaşık 200 satırdır.
