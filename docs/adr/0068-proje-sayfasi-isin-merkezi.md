# ADR-0068: Proje sayfası işin merkezidir

- **Durum:** Öneri
- **Tarih:** 2026-12-28
- **Kaynak:** Modül Kitapçığı 24 (project), ADR-0062 (sayfa tanıtım turu)

## Bağlam

Proje modülünün her kaydı kendi genel listesinde duruyordu: görevler, ekip, zaman, kilometre taşı, hakediş, masraf ve bağımlılık ayrı menülerdi.
Proje kaydı uzun bir formdu; altındaki panellerden açılan kayıt genel listeye dönüyordu. Kullanıcı bir projenin ne durumda olduğunu,
sırada ne yapması gerektiğini ve faturanın nereden kesileceğini sayfaları tek tek gezerek buluyordu.

## Karar

- **Proje sayfası sekmelidir:** Genel bakış, Görevler, Plan, Ekip, Zaman, Faturalama (iç projede Masraflar), Proje bilgileri. Üst bölüm (kimlik,
  süreç düğmeleri, ilerleme, süre, maliyet, fatura bekleyen) bütün sekmelerde aynıdır (`presentation/http/project-head.ts`). Sekme, kaydını okuma
  izni olmayan kullanıcıda görünmez.
- **Genel bakış sıradaki işi söyler.** Hazırlıkta başlatma adımları, sürerken dikkat isteyen konular listelenir; her konunun yanında işin yapıldığı
  ekrana giden düğme durur. Konular `domain/health.ts` içindeki kurallardan gelir; metni ve bağlantısı `presentation/http/signals.ts`'tedir.
  Çalışma alanı aynı listeyi kişinin yönettiği projeler için gösterir.
- **Sağlık üç basamaklıdır:** yolunda, riskli, müdahale gerekli. Veritabanında saklanmaz, `ListProjectHealth` sorgusu kayıtlardan hesaplar.
- **İlerleme biten işten hesaplanır,** harcanan süreden değil. Bütün işlerin tahmini süresi varsa onunla ağırlıklandırılır. Harcanan süre bütçedir;
  bütçesini aşan iş "bitti" görünmez.
- **Alt kayıtlar projeye döner.** Yolu projeden geçer (`presentation/http/place.ts`); `back=project` ile gönderilen form ilgili sekmeye döner.
- **Faturalama sözleşme türüne göredir.** Sabit fiyatta kilometre taşları, hakedişte hakedişler, zaman ve malzemede onaylı zaman. Bütün projelerin
  bekleyen faturası "Faturalanacaklar" sayfasındadır.
- **Kapanış ayrı bir sayfadır:** açık görev, onaylanmamış zaman, faturalanmamış tutar ve taslaklar görülmeden kapatılmaz. Yalnızca onaylanmamış zaman
  engeller (kural 1), öbürleri uyarıdır.
- **Plan kopyalama** şablonun yerini tutar: görevler, bağımlılıklar, kilometre taşları ve istenirse ekip, görevi olmayan projeye kopyalanır.
- **Menü kısalır.** Pano, takvim ve bağımlılık listeleri menüden kalkar; listelerin "Görünüm" düğmelerinde ve proje sekmelerinde durur. Adresler değişmez.

## Sonuçlar

- `ProjectPanel` yuvası başka modüllere açık kalır, panelleri Genel bakışta görünür; modül kendi kayıtlarını artık panelle göstermez.
- `/project/gantt` bütün açık projeleri gösterir; `?projectId=` verilirse projenin Plan sekmesine yönlenir.
- `ListProjectHealth` projelerin görev ve zaman kayıtlarını okur. Kayıt sayısı büyürse özet tablosu gerekir.
- Yeni bir konu eklemek için kural `health.ts`'e, metni `signals.ts`'e yazılır; TypeScript eksik metni derlemede yakalar.

## Değerlendirilen alternatifler

- **Genel listeleri proje süzgeciyle açmak:** az iş ister, ama proje bağlamı ilk tıklamada kaybolur.
- **Bütün sekmeleri tek sayfada yüklemek:** geçiş hızlıdır, ama her açılışta bütün kayıtlar okunur ve sekmenin adresi paylaşılamaz.
- **Ayrı şablon kaydı:** bakımı ayrı bir iştir; biten benzer proje zaten güncel şablondur.
