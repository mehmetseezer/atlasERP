# project · Proje

## Amaç ve kapsam

Müşteri projelerini ve iç projeleri planlar, zaman ve maliyeti izler, faturalanabilir işi finansa aktarır. Kapsam:

- Proje: müşteri, sözleşme türü (sabit fiyat, zaman ve malzeme, hakediş, iç proje), bütçe (saat ve tutar), başlangıç/bitiş, proje yöneticisi, ekip.
- İş kırılımı: aşama, görev, alt görev; tahmini süre, atanan kişi, bağımlılık (bitir-başla), kilometre taşı.
- Görünümler: liste, kanban (görev durumu), Gantt (zaman çizelgesi), takvim.
- Zaman kaydı (timesheet): kişi, görev, tarih, süre, açıklama, faturalanabilir mi; haftalık zaman çizelgesi girişi ve onayı.
- Masraf ve malzeme: projeye yansıtılan masraf ve stok çıkışı (stock kuruluysa referans).
- Faturalama: zaman ve malzeme (onaylı zaman kayıtları × fiyat), kilometre taşı (sabit fiyat), hakediş (ilerleme yüzdesi).
- Kârlılık: gelir (faturalanan), maliyet (zaman × saatlik maliyet + masraf), kâr marjı, kalan bütçe.
- Kapasite: kişi bazında haftalık kapasite, atanmış iş ve izin (hr) ile doluluk.

## Kapsam dışı

- Destek talepleri: `helpdesk` (zaman kaydını bu modüle yazar).
- İnşaat hakediş mevzuatı (kamu ihale hakediş belgeleri): sonraki sürüm.
- Kaynak planlama optimizasyonu: sonraki sürüm.

## Bağımlılıklar

Zorunlu: `base`, `contacts`. Opsiyonel: `hr`, `sales`, `finance`. Komut verdiği: `finance` (`CreateInvoiceDraft`). Dinlediği olaylar: `sales.order-confirmed.v1` (hizmet satırı "proje oluştur" ise), `hr.leave-approved.v1` (kapasite).

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`project_projects`** | Proje | `code`, `name`, `partner_id`, `billing_type` (`fixed`, `time_material`, `progress`, `internal`), `manager_user_id`, `start`, `end`, `budget_hours`, `budget_amount`, `currency_code`, `sales_order_ref`, `status`, `privacy` (`team`, `company`) |
| `project_members` | Ekip | `project_id`, `user_id`, `role`, `bill_rate`, `cost_rate` |
| **`project_tasks`** | Görev | `project_id`, `parent_id`, `phase_id`, `name`, `description`, `assignee_ids`, `status_id`, `priority`, `planned_start`, `planned_end`, `estimate_hours`, `progress`, `is_milestone`, `billable`, `ticket_ref` |
| `project_task_links` | Bağımlılık | `from_task_id`, `to_task_id`, `type` (`finish_start`), `lag_days` |
| `project_statuses` | Görev durumu | `name`, `sequence`, `is_done`, `project_id` (projeye özel) |
| **`project_timesheets`** | Zaman kaydı | `project_id`, `task_id`, `user_id`, `date`, `hours`, `description`, `billable`, `status` (`draft`, `submitted`, `approved`, `invoiced`), `invoice_ref`, `source` (`manual`, `helpdesk`) |
| `project_expenses` | Masraf | `project_id`, `date`, `description`, `amount`, `billable`, `markup`, `source_ref` |
| `project_milestones` | Faturalama kilometre taşı | `project_id`, `name`, `amount`, `due_date`, `reached_at`, `invoice_ref` |
| `project_progress_bills` | Hakediş | `project_id`, `number`, `period`, `progress_percent`, `cumulative_amount`, `previous_amount`, `this_amount`, `invoice_ref` |

## Durum makinesi

Proje: `draft` → `active` → `on_hold` ↔ `active` → `done` · `cancelled`. Zaman kaydı: `draft` → `submitted` → `approved` → `invoiced` (geri alma: fatura iptalinde `approved`). Görev durumu projeye özel aşamalardır, son aşama `is_done`.

## İş kuralları

1. Zaman kaydı kapalı veya iptal edilmiş projeye girilemez. Günlük toplam (ayar, varsayılan 24) aşılamaz.
2. Onaylanmamış zaman kaydı faturalanamaz; onaylayan proje yöneticisidir.
3. Zaman ve malzeme faturası: onaylı, faturalanabilir ve faturalanmamış kayıtlar seçilir; satır fiyatı üye `bill_rate` veya projenin fiyat listesinden gelir; `finance.CreateInvoiceDraft` ile taslak açılır, kayıtlar `invoiced` olur. `finance.invoice-cancelled` olayı geri alır (project finance olaylarını opsiyonel bağımlılık nedeniyle dinler; dependency tablosuna eklenmiştir).
4. Sabit fiyatlı projede kilometre taşına ulaşıldığında (görev `is_milestone` tamamlandı) fatura önerisi oluşur.
5. Hakediş: kümülatif ilerleme × sözleşme bedeli − önceki hakedişler = bu dönem tutarı.
6. Maliyet = zaman × `cost_rate` (veya payroll kuruluysa sorgu ile ortalama maliyet, ayar) + masraflar.
7. Satış siparişindeki hizmet ürünü "proje oluştur" ayarlıysa `sales.order-confirmed.v1` ile proje veya görev oluşturulur; tekrar gelen olay ikinci proje açmaz.
8. Görev bağımlılığında öncül görev bitmeden ardıl görev "devam ediyor" durumuna alınamaz (ayar: uyar/engelle).
9. Gizlilik `team` olan projeyi yalnızca ekip üyeleri ve `project.project.read_all` izni olanlar görür.

## Ekranlar ve menü

Modül seçicide **Proje** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Proje çalışma alanı (görevlerim, bu haftaki zaman çizelgem, onay bekleyen zamanlar, bütçesi aşılan projeler, yaklaşan kilometre taşları) | Çalışma alanı |
| Projeler | Projeler | Liste, Kanban, Kayıt (sekmeler: Görevler, Gantt, Zaman, Masraf, Faturalama, Kârlılık) |
| Görevler | Görevlerim, Tüm görevler | Liste, Kanban, Takvim |
| Zaman | Zaman çizelgem, Onay bekleyenler | Haftalık giriş tablosu, Liste |
| Faturalama | Faturalanacak zamanlar, Hakedişler | Liste |
| Raporlar | Bölüm "Raporlar" | Rapor |
| Kurulum | Görev durumları, Proje şablonları, Ücret oranları | Liste, Kayıt |

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Komut | `LogTime(projectRef, taskRef?, userId, date, hours, description, source)` | helpdesk |
| Komut | `CreateProjectFromSource(source, partner, template?)` | sales olayına ek olarak dış kullanım |
| Sorgu | `GetProject(id)`, `ListProjectsByPartner(partnerId)` | helpdesk, portal |
| Olay | `project.project-created.v1`, `project.project-closed.v1` | |
| Olay | `project.task-done.v1`, `project.milestone-reached.v1` | |
| Olay | `project.timesheet-approved.v1` | payroll fazla mesai için opsiyonel kullanım |

## İzinler

`project.project.read|read_all|create|update|delete|close`, `project.task.read|manage`, `project.timesheet.log|approve|read_all`, `project.billing.manage`, `project.cost.read` (maliyet ve kârlılık), `project.report`, `project.settings.manage`. Kayıt kuralı: "üyesi olduğum projeler".

## Ayarlar

Zaman kaydı birimi (15 dk, 30 dk), günlük üst sınır, onay zorunluluğu, maliyet kaynağı, varsayılan proje şablonu, bağımlılık kuralı (uyar/engelle).

## Raporlar

Proje kârlılığı, bütçe ve gerçekleşen (saat ve tutar), zaman raporu (kişi, proje, faturalanabilir oranı), kapasite ve doluluk, geciken görevler, faturalanmamış iş (WIP).

## Bildirimler

Görev atandı → atanan; zaman çizelgesi onaya gönderildi → proje yöneticisi; bütçenin %80'i kullanıldı → proje yöneticisi; kilometre taşına ulaşıldı → proje yöneticisi ve finans.

## Türkiye'ye özgü

Hakediş usulü faturalama (özel sektör); serbest meslek faturalarında stopaj ve KDV tevkifatı finance tarafından uygulanır.

## Özel alanlar

Proje, görev, zaman kaydı.

## Kabul kriterleri

1. Onaylı 10 saat × 1.500 TL zaman kaydı 15.000 TL taslak fatura satırı oluşturur ve kayıtlar `invoiced` olur; fatura iptalinde `approved`'a döner.
2. Kapalı projeye zaman kaydı girilemez.
3. %40 ilerlemeli, 1.000.000 TL'lik projenin ikinci hakedişi (önceki %25) 150.000 TL'dir.
4. Aynı satış siparişi olayı iki kez geldiğinde tek proje oluşur.
5. Ekip gizlilikli proje üye olmayan kullanıcının listesinde görünmez.

## Sürüm aşamaları

- **MVP:** Proje, görev (liste ve kanban), zaman kaydı ve onay, zaman ve malzeme faturalama, bütçe takibi.
- **v1.1:** Gantt ve bağımlılık, kilometre taşı ve hakediş, masraf, kârlılık, sales olayından proje, kapasite.
- **Sonra:** Kaynak planlama, proje portalı (müşteri görünümü), şablon kütüphanesi.
