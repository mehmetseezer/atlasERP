# ADR-0037: Builder'da kayıt tasarımı ve birlikte benzersiz alanlar

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** `docs/builder-eksikleri.md`; ADR-0023

## Bağlam

Builder'dan çıkan formun bölümleri, listenin sütunları ve sırası, kaydın başlığı üreticinin tahminiydi; değiştirmek için
üretilen dosya elle düzenleniyordu. `helpdesk` ekip ve kullanıcının birlikte tekilliğini, saat ve e-posta denetimini elle yazdı.

## Karar

**Tasarım tanımın parçasıdır.** Alana `section`, `help`, `format`; kayda `title`, `unique`, `list`, `copy` eklenir. Hepsi
isteğe bağlıdır. Verilmeyen anahtar üretilen dosyayı değiştirmez; var olan modüller yeniden üretilince fark çıkmaz.

**Birlikte benzersizlik iki yerde denetlenir.** Uygulama katmanı hangi alanların çakıştığını söyler, tablodaki kısmi benzersiz
indeks eşzamanlı kaydı durdurur. Alanlardan biri boşsa kural uygulanmaz.

- Tutar ve ondalık alan kurala giremez: metin olarak saklanır, "1,0" ile "1" eşit sayılmaz.
- Salt okunur ya da düğmenin sorduğu alan kurala giremez: çakışmayı kullanıcı formda düzeltemez.
- Kural sonradan eklenirken tekrar eden kayıt varsa migration durur. Hangi kaydın kalacağına builder karar vermez.

**Biçim listesi SDK'dadır** (`TEXT_FORMATS`). Üretilen kod düzenli ifadeyi kopyalamaz; düzeltme bütün modüllere ulaşır.

**Kopyalama yeni bir komut değildir.** Yeni kayıt formu `?from=<kayıt>` ile dolu açılır; kayıt normal oluşturma komutuyla
yazılır. İzin, denetim ve görünürlük kuralı aynıdır. Benzersiz, gizli ve izne bağlı değerler taşınmaz.

**Önizleme tarayıcıdadır ve yaklaşıktır.** Sunucuda gerçek şablonu çizmek her tuşta üretim gerektirirdi. Bölüm ve sütun kuralı
üreticidekiyle aynıdır; değişecek dosyalar yazmadan önce yine satır satır gösterilir.

## Sonuçlar

- `helpdesk` gibi modüllerdeki elle yazılmış denetimler yerinde kalır.
- Sistemin yazdığı alan yeni kayıt formunda artık görünmez. Bu, salt okunur alanı olan kayıtlar yeniden üretilince fark çıkarır.
- Hesaplanan değeri saklamak, hazır süzgeçli liste ve durumdan duruma kilitlenen alan kapsam dışıdır.
