# ADR-0057: Kullanıcının kendi parolası

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Mimari Kitapçığı v2.1, Bölüm 8.5

## Bağlam

Parolayı yalnızca yönetici belirleyebiliyordu. "Değiştirmek zorunda" bilgisi saklanıyor ama girişte uygulanmıyordu; yöneticinin bildiği parola
kalıcı oluyordu.

## Karar

- **Kullanıcı parolasını kendisi değiştirir** (`/account/password`): mevcut parola sorulur, deneme sayısı giriş kilidiyle ortaktır.
- **Zorunlu değişim girişte uygulanır.** Kullanıcı parolasını değiştirene kadar başka sayfa açamaz. Yöneticinin parola formunda seçenek
  işaretli gelir.
- **Unutulan parola e-postadaki bağlantıyla sıfırlanır.** Bağlantı 60 dakika geçerli ve tek kullanımlıktır; gönderim anında üretilir,
  veritabanında yalnızca özeti durur. Adresi `APP_URL`'den kurulur, istekteki Host başlığından değil.
- **Hesabın varlığı belli edilmez:** hesap olsun olmasın aynı ileti gösterilir ve aynı iş kuyruğa girer.
- **Parola değişince kullanıcının bütün oturumları kapanır** ve denetim kaydı yazılır.

## Sonuçlar

- Sıfırlama için SMTP tanımlı olmalıdır; değilse sayfa yöneticiye yönlendirir.
- `core_sessions.user_id` artık doluyor. Oturum verisi iç içe saklandığı için bu kolon boş kalıyor, parola değişince oturumlar kapanmıyordu.
- API anahtarları parola değişince iptal olmaz; ayrı ayrı iptal edilir.

## Değerlendirilen alternatifler

- **Yöneticinin geçici parola üretmesi:** her unutmada yöneticiyi meşgul eder ve parolayı ikinci bir kişiye öğretir. SMTP yoksa yol budur.
