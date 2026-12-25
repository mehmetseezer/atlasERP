# ADR-0016: Sayfa öğelerinin CSS ve JS kodu

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-25
- **Kaynak:** Mimari Kitapçığı v2.1 Bölüm 8.10 ve 14.4; ADR-0008, ADR-0014

## Bağlam

Tasarlanan sayfada her öğenin görünüşü ve davranışı tek tek değiştirilebilmelidir. Serbest CSS sayfanın geri kalanını
bozabilir; serbest JS sayfayı açan herkesin oturumunda ve onun yetkisiyle çalışır.

## Karar

- Kod, sayfa ağacıyla birlikte modülün kaynak kodundadır (`builder/pages/<sayfa>.json`). Buradan
  `resources/pages/<sayfa>.css` ve `.js` üretilir; veritabanında kod tutulmaz.
- Yalnızca builder'ın açık olduğu geliştirme ortamında, `base.settings.manage` izni olan kullanıcı yazabilir. Canlı
  sistemde yazma yolu yoktur. Yazma denetim kaydına düşer; değişikliğin kendisi PR'da görünür.
- CSS her öğe için `@scope` içine yazılır ve yalnızca o öğeye uygulanır. Ayraçları kapanmayan CSS, sayfanın tamamını
  etkileyen kurallar (`@import`, `@font-face`, `@keyframes`) ve `position: fixed` reddedilir.
- JS sayfaya gömülmez. Oturum isteyen `/addon-assets/<modül>/pages/<sayfa>.js` adresinden yüklenir; CSP değişmez, dış
  adresten betik yüklenemez. Üretirken yalnızca yazımı denetlenir, tuvalde çalıştırılmaz.
- Öğe betiği `(el, signal)` alır. Bir öğenin hatası öbürlerini durdurmaz; sayfadan çıkınca `signal` kesilir.

## Sonuçlar

- Öğe betiği güvenilen koddur: modülün geri kalanı gibi gözden geçirilmelidir. Yalıtılmış değildir, sayfanın tamamına erişebilir.
- Kaynağı görme izni sunucuda denetlenir; betik kullanıcının göremediği veriyi okuyamaz.
- `@scope` desteklemeyen eski tarayıcıda öğe CSS'i uygulanmaz, sayfa çalışır.

## Değerlendirilen alternatifler

- **Veritabanında saklamak:** canlıda düzenleme sağlar; gözden geçirilmemiş kod bütün kullanıcıların oturumunda çalışır.
- **iframe içinde çalıştırmak:** yalıtım sağlar; öğeye ve sayfanın kayıtlarına erişemediği için istenen işi yapamaz.
