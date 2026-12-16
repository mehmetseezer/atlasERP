# ADR-0011: Arayüz teknolojisi

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-16
- **Kaynak:** Mimari Kitapçığı v2.1 — Bölüm 1.2, 1.3, 14.1–14.7

## Bağlam

Önceki taslaklarda ara aşama olarak "island mimarisi" (Edge sayfaları içine gömülü,
SSR edilen React bileşenleri) değerlendirilmişti. Mevcut projede zaten kurulu ve çalışır
durumdaki bağımlılıklar (@hotwired/turbo, alpinejs, sortablejs, edge.js, hot-hook,
better-sqlite3) sunucu öncelikli bir yönün seçilmiş olduğunu gösteriyor. İki ayrı render
motoru (Edge + React) kurmak spekülatif karmaşıklık eklerdi (Bölüm 14.1).

## Karar

Arayüzde **tek render yolu** vardır: **Edge.js**. Zengin ve çok adımlı etkileşim
(modül-builder dahil) ayrı bir SPA çerçevesi veya hidrasyon katmanıyla değil, aynı
sunucu-render edilen HTML üzerinde aşağıdaki araçlarla sağlanır:

| Katman | Teknoloji | Not |
| --- | --- | --- |
| Şablon motoru | Edge.js 6 | Tek render yolu |
| Sayfa gezinme / bölge / akış | @hotwired/turbo (Drive, Frames, Streams) | Bölüm 14.2 |
| Noktasal etkileşim | Alpine.js | Paylaşılan durum tutmaz (Bölüm 14.3) |
| Sürükle-bırak | SortableJS | Modül-builder temeli (Bölüm 14.4) |
| CSS | Tailwind CSS v4 + @tailwindcss/vite | |
| Build / HMR | Vite 8 + @adonisjs/vite | |
| Gerçek zamanlı | @adonisjs/transmit (SSE) | Outbox → Transmit → Turbo Stream (Bölüm 14.5) |
| Geliştirme hızlandırma | hot-hook | Yalnızca geliştirme (Bölüm 14.6) |
| İkonlar | @tabler/icons-webfont | Font tabanlı |

- Turbo Drive varsayılan gezinmedir; Frames satır içi düzenleme, sihirbaz adımı, modal
  ve builder özellik paneli için; Streams çoklu bölge ve gerçek zamanlı güncellemeler için
  kullanılır. Üçü de aynı Edge şablonlarını yeniden kullanır; ayrı bir "client model" yoktur.
- Bileşenler Edge partial'larıdır ve `packages/ui` içindeki component registry'ye kaydedilir.
  Modül-builder SortableJS ile aynı partial'ları kullanır (Bölüm 14.4).
- Hazır bileşen kütüphanesi (Microsoft Fluent UI 2 görsel diline dayalı) Edge partial'ları
  olarak ayrıca oluşturulur; bu ADR yalnızca kayıt mekanizmasını kapsar.
- hot-hook ile rolling restart birbirinin yerine geçmez: hot-hook üretimde çalışmaz; üretim
  modül yaşam döngüsü ADR-0005'teki rolling restart modelidir.

## Sonuçlar

- React/Vue gibi bir SPA çerçevesi veya island/hidrasyon katmanı eklenmez (Bölüm 1.4
  kapsam dışı, 10.4 mimari kural özeti).
- Addon'lar arayüzlerini `resources/views` altında Edge partial'ları olarak sunar.
- Gerçek zamanlı akış Outbox üzerinden geçtiği için UI güncellemeleri olay teslimat
  garantilerini (Bölüm 6.4) devralır.

## Değerlendirilen alternatifler

- **Island mimarisi (Edge + SSR React):** İki render motoru ve hidrasyon karmaşıklığı; geri alındı.
- **Tam SPA (React/Vue + REST):** Sunucu-render tek yolu ve mevcut altyapıyla çelişir; kapsam dışı.
