# ADR-0031: Filo sürücüsü, km zinciri ve fatura

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Modül Kitapçığı 29 (Filo)

## Bağlam

Aracı kullanan kişi her zaman şirketin personeli ya da programın kullanıcısı değildir. Km; yakıt, servis, atama ve elle okuma olmak üzere dört
yerden gelir, kayıtlar geriye dönük girilebilir ve gösterge değişebilir. Kitapçık yalnızca `base` modülünü zorunlu tutar.

## Karar

- **Sürücü filonun kendi kaydıdır.** İstenirse bir personele ve bir kullanıcıya bağlanır; bir kullanıcı tek sürücüye bağlı olabilir.
- **Sürücü yalnızca kullandığı aracı görür.** Atama yapılınca araca ve o dönemin kayıtlarına sürücünün kullanıcısı yazılır; görünürlük kuralı bu
  alana bakar. Module builder'ın "kendi kayıtları" kuralı bunun için salt okunur alanı da kabul eder. Sürücüsü olmayan aracı yalnızca filoyu
  yöneten görür.
- **Bütün km'ler tek zincirdedir** (`odometer-log`). Yakıt, servis ve atama kaydı kendi okumasını yazar, silinince geri alır. Yeni okuma,
  tarihindeki önceki okumadan küçük ve sonrakinden büyük olamaz. Gösterge değişimi işaretlenir; servis aralığı ve maliyet toplam km'ye bakar.
- **Tüketim tam dolumdan tam doluma** hesaplanır; aradaki kısmi dolumlar yakıta eklenir.
- **Ekstre satırı kaybolmaz.** Eşleşen satır, formla aynı kurallardan geçerek yakıt kaydına döner; öbürü nedeniyle birlikte bekler. Biçimi bozuk
  dosyanın tamamı reddedilir.
- **Fatura finansındır.** Yakıt ve servis kaydından satıcı faturası taslağı açılır; faturası olan kaydın tutarı ve tedarikçisi değişmez.
- `contacts`, `hr`, `assets` ve `finance` isteğe bağlıdır; kurulu olmayanın alanı ekranda görünmez.

## Sonuçlar

- Sürücüye yansıtılan ceza bordroya kendiliğinden geçmez; dönemde değişken giriş olarak girilir.
- Boş bırakılan muayene bitişi hususi otomobil ve motosiklette 3 yıl, sonra 2 yıl; öbür araçlarda 1 yıldır. Traktör gibi istisnalarda tarih elle girilir.
- MTV taksit tutarı hesaplanmaz; ocak ve temmuzda açılan kayda elle yazılır.
- Maliyet raporunda amortisman yoktur; sigorta ve vergi aylara bölünmez.

## Değerlendirilen alternatifler

- **Sürücüyü doğrudan İK personeli yapmak:** `hr` zorunlu olurdu, dış sürücü tanımlanamazdı.
- **Km'yi her kaydın kendi alanında bırakmak:** geriye dönük kayıtta sıra denetlenemezdi.
