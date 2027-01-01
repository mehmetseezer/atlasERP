# ADR-0066: Dosya ve resim yükleme: ortak alan, işlenen resim, profil resmi

- **Durum:** Öneri
- **Tarih:** 2026-12-28
- **Kaynak:** Mimari Kitapçığı v2.1, 8.10 (yükleme); Modül Kitapçığı 02 "Etkinlik akışı, yorum ve ekler", 12 (Ürün); ADR-0054, ADR-0055

## Bağlam

Dosya deposu, Ekler paneli ve ürün görselleri vardı, ama her ekran çıplak bir dosya kutusu kullanıyordu. Kurulum ayarı 20 MB derken HTTP
katmanı 5 MB'ta kesiyordu. Telefonla çekilen ürün resmi olduğu gibi (birkaç MB, yan dönmüş, çekim yeriyle) saklanıyor, listede de tam boy
gösteriliyordu. Kullanıcının resmi yoktu.

## Karar

- **Yükleme alanı ortaktır:** `ui::components/file_drop` sürükle bırak ve çoklu seçim verir. `auto` ile dosya seçilince yüklenir. Tarayıcıdaki
  denetim erken uyarıdır; türe ve içeriğe sunucu karar verir.
- **Sınır tek yerdedir:** `ATLAS_UPLOAD_MAX_MB` (varsayılan 20), `ATLAS_UPLOAD_EXTENSIONS`. Bir istek en çok iki dosya sınırı kadar veri taşır.
  İçe aktarma dosyaları 5 MB'ta kalır: tümü belleğe alınıp satır satır işlenir.
- **Route ne aldığını söyler:** `uploads: 'documents'` belgeyi olduğu gibi, `uploads: 'images'` resmi saklanacak hâliyle verir. Aynı alandaki bütün
  dosyalar `ctx.fileLists` içindedir; reddedilen dosya nedenini `error` alanında taşır, formda gösterilir.
- **Resim alanı işlenir, ek işlenmez.** Resmin yönü düzeltilir, uzun kenarı 2048 piksele iner, çekim yeri gibi üst verileri atılır. Kayda eklenen
  resim belgedir, özgün hâliyle saklanır. İşleme veritabanı işlemi başlamadan yapılır; yazma kilidi beklemez.
- **Küçük resim türetilir:** `ctx.files.thumbnail(id)` ilk istekte 320 piksellik WEBP üretir ve `thumbs/` altında tutar. Veritabanında ve yedekte
  yeri yoktur; silinirse yeniden üretilir. Önceden yüklenmiş resimlerde de çalışır.
- **Profil resmi kullanıcıya aittir:** `core_user_photos`; dosyası şirkete bağlı değildir. Kullanıcı kendi resmini Ayarlarım'dan değiştirir, resmi
  onunla aynı şirkete üye olanlar görür. Avatar bileşeni `userId` alır.
- **Şirket logosu belgeye basılır:** `uploads: 'print-images'` logoyu PNG ya da JPEG yapar ve 1000 piksele indirir; her PDF'e gömüldüğü için küçük
  tutulur. Dosya şirkete aittir, yalnızca çalışılan şirkette değişir. Modül logoyu `GetCompanyLogo` ile okur ve yalnızca kendi düzenlediği belgeye
  basar; gelen e-belgede bizim logomuz yer almaz. Dosyası bulunamayan logo belge çıktısını durdurmaz.
- **Tarayıcıda yalnızca resim ve PDF açılır.** Öteki türler (XML dahil) her zaman indirilir.

## Sonuçlar

- `sharp` bağımlılığı eklendi (yerel, Windows/Linux/macOS için hazır derlenmiş). Yalnızca resim işlenirken yüklenir.
- Kaldırılan profil resmi de diğer dosyalar gibi gizlenir, depodan silinmez.
- Yetkisi kalkan kullanıcı, daha önce açtığı bir resmi tarayıcı önbelleğinde en çok bir saat görebilir.
- HEIC desteklenmez; iPhone, dosya seçerken resmi JPEG'e çevirir.

## Değerlendirilen alternatifler

- **Resmi tarayıcıda küçültmek:** bağımlılık istemez, ama sunucu yine gelen dosyaya güvenmek zorunda kalır ve eski resimler küçülmez.
- **Küçük resmi yüklerken üretip tabloda tutmak:** önceki dosyalar için ayrıca bir geçiş işi gerekir ve yedek büyürdü.
- **Bulut deposu (S3):** `BlobStore` portu buna açıktır; tek makinelik kurulumda gerek yoktur.
