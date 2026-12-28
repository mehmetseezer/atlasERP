import type { PermissionRegistry } from '@atlas/sdk'

/** Modül Kitapçığı edocument, "İzinler". */
export function registerPermissions(permissions: PermissionRegistry): void {
  permissions.define('edocument.workspace.read', { label: 'e-Belge çalışma alanını görüntüle' })
  permissions.define('edocument.document.read', { label: 'e-Belgeleri ve faturadaki e-Belge panelini görüntüle' })
  permissions.define('edocument.document.send', { label: 'Kuyruktaki e-belgeyi gönder' })
  permissions.define('edocument.document.resend', { label: 'Hatalı e-belgeyi yeniden gönder' })
  permissions.define('edocument.document.cancel', { label: 'GİB portalında iptal edilen e-Faturayı bildir, reddedilen belgeyi kapat' })
  permissions.define('edocument.document.write-message', { label: 'e-Belgeyi alıcıya e-postayla gönder, kayıttan e-posta yaz' })
  permissions.define('edocument.document.record', { label: 'e-Belge durumunu işle (yalnızca sistem)' })
  permissions.define('edocument.retail.issue', { label: 'Perakende satışa e-Arşiv fatura düzenle ve iptal et' })
  permissions.define('edocument.inbox.read', { label: 'Gelen e-belgeleri görüntüle ve entegratörden al' })
  permissions.define('edocument.inbox.respond', { label: 'Gelen ticari faturaya ve irsaliyeye kabul ya da ret yanıtı ver' })
  permissions.define('edocument.inbox.convert', { label: 'Gelen belgeyi alış faturasına ya da mal kabule dönüştür' })
  permissions.define('edocument.taxpayer.query', { label: 'e-Fatura mükellefi sorgula' })
  permissions.define('edocument.settings.manage', { label: 'e-Belge ayarlarını, serileri ve alıcı senaryolarını yönet' })
  permissions.define('edocument.provider.manage', { label: 'Entegratör bağlantısını yönet' })
  // atlas:permissions
}
