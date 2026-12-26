# ADR-0062: Sayfa tanıtım turu

- **Durum:** Öneri
- **Tarih:** 2026-12-27
- **Kaynak:** Modül Kitapçığı 02 · Module builder, Mimari Kitapçık 14.4

## Bağlam

Programı ilk kez açan ya da bilmediği bir sayfaya gelen kullanıcı, sayfanın ne işe yaradığını ve düğmelerin ne yaptığını ekranda adım adım görmek istiyor.
Tur sonradan yeniden açılabilmeli ve Modül Oluşturucu'nun ürettiği modüllerde de bulunmalı.

## Karar

- **Tur iki kaynaktan kurulur.** Süzgeç, işlem bölmesi ve bilgi bölmesi gibi ortak parçalar her sayfada aynı seçiciyle bulunur ve ortak
  metinle anlatılır (`packages/ui` tour_steps.js). Modül ve sayfanın ne işe yaradığı modülün `resources/tours.json` dosyasındadır. Dosya
  isteğe bağlıdır; onsuz da tur çalışır. Modülün tanıtımı yalnızca başlangıç sayfasında anlatılır.
- **Kendiliğinden yalnızca ana sayfada, bir kez başlar.** O tur üst çubuktaki soru işaretini de anlatır; öteki sayfalarda turu
  kullanıcı soru işaretiyle ya da adresin sonuna `#tour` yazarak açar. Kullanıcı işe başladıysa ya da pencere açıksa beklenir.
- **Kayıt sunucudadır ve kullanıcıya aittir** (`core_tour_seen`). Başka bilgisayarda ya da şirkette tur yeniden başlamaz.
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
- **Her yeni sayfada kendiliğinden başlatmak:** ilk sürüm böyleydi; kullanımda bıktırdığı için kaldırıldı.
- **Tarayıcıda saklamak:** her bilgisayarda tur yeniden başlardı.
- **Her sayfaya elle adım yazmak:** arayüz değişince yüzlerce metin eskirdi.
