# ADR-0062: Sayfa tanıtım turu

- **Durum:** Öneri
- **Tarih:** 2026-12-27
- **Kaynak:** Modül Kitapçığı 02 · Module builder, Mimari Kitapçık 14.4

## Bağlam

Programı ya da bir modülü ilk kez açan kullanıcı, sayfanın ne işe yaradığını ve düğmelerin ne yaptığını ekranda adım adım görmek istiyor.
Tur sonradan yeniden açılabilmeli ve Modül Oluşturucu'nun ürettiği modüllerde de bulunmalı.

## Karar

- **Tur iki kaynaktan kurulur.** Süzgeç, işlem bölmesi ve bilgi bölmesi gibi ortak parçalar her sayfada aynı seçiciyle bulunur ve ortak
  metinle anlatılır (`packages/ui` tour_steps.js). Modül ve sayfanın ne işe yaradığı modülün `resources/tours.json` dosyasındadır. Dosya
  isteğe bağlıdır; onsuz da tur çalışır.
- **Görülen adım bir kez anlatılır.** Kayıt sayfa, modül ve ortak parça bazındadır. Süzgeci bir listede öğrenen kullanıcıya başka listede
  yeniden anlatılmaz; yeni sayfada yalnızca o sayfanın tanıtımı ve görmediği parçalar açılır. Kendiliğinden tur en çok yedi adımdır ve
  sayfanın yalnızca ilk açılışında başlar.
- **Kayıt sunucudadır ve kullanıcıya aittir** (`core_tour_seen`). Başka bilgisayarda ya da şirkette tur baştan başlamaz.
- **Kendiliğinden tur işi bölmez.** Kullanıcı sayfada işe başladıysa, pencere açıksa, form hatayla döndüyse başlamaz. İlk kartta ve kullanıcı
  menüsünde kalıcı kapatma vardır. Üst çubuktaki soru işareti ya da adresin sonuna `#tour` turu her zaman açar.
- **Hedef, CSS seçicisi değil addır:** ortak parça, form alanı, düğmenin yazısı ya da `data-tour` işareti. Ekranda olmayan hedefin adımı atlanır;
  yetkisi olmayan kullanıcıya göremediği düğme anlatılmaz.
- **Katman `<body>` dışındadır.** Turbo'nun sayfa değişimi ve canlı yenileme ona dokunmaz.
- **Modül Oluşturucu tur dosyasını düzenler** (`/_dev/builder/modules/<modül>/tours`). Yeni modülün açıklaması turunun ilk metni olur.

## Sonuçlar

- Menüye eklenen her sayfaya bir cümle yazılır; eksik kalan sayfayı `tours.e2e.test.ts` bulur.
- Metin değişince turu görmüş kullanıcıya yeniden gösterilmez.
- Tur metinleri tek dildir (Türkçe).

## Değerlendirilen alternatifler

- **Hazır kütüphane (driver.js, Shepherd):** vurgulama kısmı küçüktür; Fluent görünümü, ekran ölçeği ve Turbo uyumu için yine sarmalamak gerekirdi.
- **Tarayıcıda saklamak:** her bilgisayarda tur yeniden başlardı.
- **Her sayfaya elle adım yazmak:** arayüz değişince yüzlerce metin eskirdi.
