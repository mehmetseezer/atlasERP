# ADR-0025: Ekipman duruşu ve iş merkeziyle eşleme

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Modül Kitapçığı 27 (Bakım), kabul kriteri 3; D365 Asset Management (duruş kaydı)

## Bağlam

Ekipmanın durumunu dört yer değiştirir: kullanıcı, arıza bildirimi, bakım iş emri ve üretimdeki iş merkezi. İş merkezi de
ekipman durunca durmalıdır. İki yönlü eşlemede olaylar birbirini tetikler ve aynı arızaya ikinci iş emri açılabilir. Kitapçık
bunu olaydaki bir `origin` alanıyla önler. Üretim, bakım kurulu olmadan da çalışmalıdır.

## Karar

- Durum ve duruş kaydı (`maintenance_downtimes`) aynı işlemde değişir. Bir ekipmanın aynı anda tek açık duruşu olur; bunu
  kısmi tekil indeks sağlar. MTBF, MTTR ve iş emrinin duruş süresi bu kayıtlardan hesaplanır.
- Duruşun sahibi onu başlatan iş emridir; ekipman o iş bitince çalışır. Arızalı ekipmanda biten önleyici iş ekipmanı çalıştırmaz,
  iptal edilen düzeltici iş arızayı kapatmaz.
- Bildirim tek başına ekipmanı durdurmaz. "Ekipman çalışmıyor" işaretli bildirim kabul edilince duruş, bildirim anından sayılır.
- İş merkezine komut arka planda, sistem kullanıcısıyla gider; teknisyene üretim izni gerekmez. Komut bir fark değil sonuçtur:
  iş merkezinin durumu, ona bağlı ekipmanların o anki durumundan hesaplanır (arızalı, bakımda, çalışır). Yinelenen ya da geciken
  olay aynı sonucu verir.
- İş merkezi üretimden arızalı işaretlenirse arıza bildirimi açılır. Bağlı ekipmanlardan biri zaten çalışmıyorsa bildirim
  açılmaz; `origin` alanının yerini bu denetim tutar ve üretimin sözleşmesi değişmez.
- Birden çok ekipman bağlıysa bildirim en kritik olana açılır.

## Sonuçlar

- Üretim, bakımı bilmez. Bakım kaldırılırsa iş merkezi elle yönetilmeye devam eder.
- İş merkezinin durumu ekipmandan birkaç saniye sonra değişir.
- Ekipman dururken iş merkezi bağı değiştirilemez; yoksa eski iş merkezi arızalı kalırdı.

## Değerlendirilen alternatifler

- **Olaya `origin` alanı:** üretimin sözleşmesini değiştirir ve elle yapılan değişiklikte döngüyü yine durum denetimi keser.
- **Aynı işlemde çağırmak:** üretimdeki bir hata bakım iş emrinin başlamasını engellerdi.
