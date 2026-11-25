import { BaseCommand, args, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import fs from 'node:fs/promises'
import path from 'node:path'

export default class MakeAddon extends BaseCommand {
  static commandName = 'make:addon'
  static description = 'Atlas ERP için standart Odoo tarzı yeni bir iş modülü iskeleti oluşturur'

  static options: CommandOptions = {
    startApp: false,
  }

  @args.string({ description: 'Oluşturulacak modülün teknik adı (slug, örn: purchase, hr, mrp)' })
  declare name: string

  @flags.string({ description: 'Modülün görünen başlığı (örn: Satın Alma)', alias: 't' })
  declare title: string

  @flags.string({ description: 'Modül kategorisi (örn: Satın Alma, İK, Üretim)', alias: 'c' })
  declare category: string

  @flags.string({ description: 'Tabler ikon sınıfı (örn: ti ti-shopping-cart)', alias: 'i' })
  declare icon: string

  async run() {
    const slug = this.name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9_-]/g, '')
    if (!slug) {
      this.logger.error('Geçersiz modül adı girdiniz.')
      return
    }

    const title = this.title || slug.charAt(0).toUpperCase() + slug.slice(1)
    const category = this.category || 'Genel'
    const icon = this.icon || 'ti ti-box'
    const addonDir = path.join(process.cwd(), 'addons', slug)

    try {
      await fs.access(addonDir)
      this.logger.error(`"addons/${slug}" modülü zaten mevcut!`)
      return
    } catch {
      // Modül dizini yok, oluşturulabilir
    }

    this.logger.info(`📦 "${title}" (${slug}) modülü oluşturuluyor...`)

    // 1. Dizinleri oluştur
    await fs.mkdir(path.join(addonDir, 'controllers'), { recursive: true })
    await fs.mkdir(path.join(addonDir, 'models'), { recursive: true })
    await fs.mkdir(path.join(addonDir, 'migrations'), { recursive: true })
    await fs.mkdir(path.join(addonDir, 'views'), { recursive: true })
    await fs.mkdir(path.join(addonDir, 'services'), { recursive: true })

    // 2. manifest.json
    const manifest = {
      name: title,
      slug: slug,
      version: '1.0.0',
      description: `${title} yönetim modülü.`,
      author: 'Atlas Framework',
      icon: icon,
      color: '#6366f1',
      category: category,
      sequence: 30,
      active: true,
      installable: true,
      application: true,
      depends: {
        base: '^1.0.0',
      },
      routes: ['routes.ts'],
      menus: ['menus.json'],
      settings: ['settings.json'],
    }
    await fs.writeFile(
      path.join(addonDir, 'manifest.json'),
      JSON.stringify(manifest, null, 2),
      'utf-8'
    )

    // 3. addon.ts (Yaşam Döngüsü Kancaları)
    const addonTs = `import type { AddonContext } from '../../app/core/addons/types.ts'

export default {
  register({ addon }: AddonContext) {
    console.log(\`[atlas:\${addon.manifest.slug}] ✓ \${addon.manifest.name} servisleri kaydedildi\`)
  },

  boot({ addon }: AddonContext) {
    console.log(\`[atlas:\${addon.manifest.slug}] ✓ \${addon.manifest.name} modülü boot edildi\`)
  },

  /**
   * 🚀 Modül aktif edildiğinde çalışacak yaşam döngüsü kancası
   */
  async activate({ addon, runMigrations }: AddonContext) {
    console.log(\`[atlas:\${addon.manifest.slug}] 🚀 \${addon.manifest.name} aktif ediliyor...\`)

    // Geliştirici isteğe bağlı olarak migrasyonları tetikler
    if (runMigrations) {
      const migrations = await runMigrations()
      if (migrations.length > 0) {
        console.log(\`[atlas:\${addon.manifest.slug}] ✓ \${migrations.length} migrasyon uygulandı.\`)
      }
    }
  },

  /**
   * ⏸️ Modül pasife alındığında çalışacak yaşam döngüsü kancası
   */
  async deactivate({ addon }: AddonContext) {
    console.log(\`[atlas:\${addon.manifest.slug}] ⏸️ \${addon.manifest.name} pasife alındı.\`)
  },
}
`
    await fs.writeFile(path.join(addonDir, 'addon.ts'), addonTs, 'utf-8')

    // 4. menus.json
    const menus = [
      {
        id: `${slug}_root`,
        name: title,
        icon: icon,
        route: `/${slug}`,
        sequence: 30,
        children: [
          {
            id: `${slug}_list`,
            name: `${title} Listesi`,
            icon: 'ti ti-list',
            route: `/${slug}`,
            sequence: 10,
          },
          {
            id: `${slug}_create`,
            name: `Yeni Kayıt`,
            icon: 'ti ti-plus',
            route: `/${slug}/create`,
            sequence: 20,
          },
        ],
      },
    ]
    await fs.writeFile(path.join(addonDir, 'menus.json'), JSON.stringify(menus, null, 2), 'utf-8')

    // 5. settings.json
    const settings = [
      {
        id: `${slug}_settings`,
        name: `${title} Parametreleri`,
        description: `${title} modülüne ait genel çalışma kuralları ve konfigürasyon`,
        icon: 'ti ti-settings',
        route: `/${slug}/settings`,
        group: title,
        sequence: 50,
      },
    ]
    await fs.writeFile(
      path.join(addonDir, 'settings.json'),
      JSON.stringify(settings, null, 2),
      'utf-8'
    )

    // 6. routes.ts
    const className = slug.charAt(0).toUpperCase() + slug.slice(1)
    const routesTs = `import router from '@adonisjs/core/services/router'

const ${className}Controller = () => import('./controllers/${slug}_controller.ts')

export default function () {
  // ── Konfigürasyon Rotaları (Sabit rotalar önce tanımlanır) ────────────────
  router.get('/settings', [${className}Controller, 'settings']).as('${slug}.settings')
  router.post('/settings', [${className}Controller, 'updateSettings']).as('${slug}.settings.update')

  // ── Standart CRUD Rotaları ────────────────────────────────────────────────
  router.get('/', [${className}Controller, 'index']).as('${slug}.index')
  router.get('/create', [${className}Controller, 'create']).as('${slug}.create')
  router.post('/', [${className}Controller, 'store']).as('${slug}.store')
  router.get('/:id', [${className}Controller, 'show']).as('${slug}.show')
  router.post('/:id', [${className}Controller, 'update']).as('${slug}.update')
  router.post('/:id/delete', [${className}Controller, 'destroy']).as('${slug}.destroy')
}
`
    await fs.writeFile(path.join(addonDir, 'routes.ts'), routesTs, 'utf-8')

    // 7. Controller
    const controllerTs = `import type { HttpContext } from '@adonisjs/core/http'

export default class ${className}Controller {
  /**
   * 📋 Liste Sayfası
   */
  async index({ view, request }: HttpContext) {
    const searchQuery = request.input('q', '').trim()
    const items: unknown[] = []

    return view.render('${slug}::list', { items, searchQuery })
  }

  /**
   * ➕ Yeni Kayıt Formu
   */
  async create({ view }: HttpContext) {
    return view.render('${slug}::form', { item: null })
  }

  /**
   * 💾 Yeni Kayıt Kaydet
   */
  async store({ request, response, session }: HttpContext) {
    const name = request.input('name', '').trim()

    if (!name) {
      session.flash('error', 'Lütfen kayıt adını girin.')
      return response.redirect().back()
    }

    session.flash('success', \`"\${name}" kaydı başarıyla oluşturuldu.\`)
    return response.redirect('/${slug}')
  }

  /**
   * 🔍 Kayıt Detayı & Düzenleme
   */
  async show({ view, params, response, session }: HttpContext) {
    session.flash('info', \`Kayıt #\${params.id} inceleniyor.\`)
    return view.render('${slug}::form', { item: { id: params.id, name: 'Örnek Kayıt' } })
  }

  /**
   * ✏️ Kayıt Güncelle
   */
  async update({ request, params, response, session }: HttpContext) {
    const name = request.input('name', '').trim()
    session.flash('success', \`Kayıt #\${params.id} (\${name}) güncellendi.\`)
    return response.redirect('/${slug}')
  }

  /**
   * 🗑️ Kayıt Sil
   */
  async destroy({ params, response, session }: HttpContext) {
    session.flash('success', \`Kayıt #\${params.id} silindi.\`)
    return response.redirect('/${slug}')
  }

  /**
   * ⚙️ Modül Ayarları
   */
  async settings({ view }: HttpContext) {
    return view.render('${slug}::settings', { config: {} })
  }

  /**
   * 💾 Modül Ayarlarını Kaydet
   */
  async updateSettings({ response, session }: HttpContext) {
    session.flash('success', '${title} ayarları kaydedildi.')
    return response.redirect('/${slug}/settings')
  }
}
`
    await fs.writeFile(
      path.join(addonDir, 'controllers', `${slug}_controller.ts`),
      controllerTs,
      'utf-8'
    )

    // 8. Views (list.edge, form.edge, settings.edge)
    const listEdge = `@layout('atlas::components/layout')

@component('atlas::components/page_header', {
  title: '${title}',
  subtitle: '${title} operasyonları ve kayıt listesi'
})
  @slot('actions')
    @!component('atlas::components/button', {
      text: 'Yeni ${title} Ekle',
      href: '/${slug}/create',
      variant: 'primary',
      size: 'sm',
      icon: 'ti ti-plus'
    })
  @end
@end

<div class="space-y-6">
  @component('atlas::components/card', { flush: true })
    @slot('header')
      <div class="p-4 border-b border-slate-100 flex items-center justify-between gap-4">
        <form method="GET" action="/${slug}" class="relative w-full max-w-sm">
          <i class="ti ti-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
          <input
            type="text"
            name="q"
            value="{{ searchQuery || '' }}"
            placeholder="${title} ara..."
            class="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-slate-900 transition-colors"
          />
        </form>
      </div>
    @end

    @if(items && items.length)
      <div class="divide-y divide-slate-100">
        @each(item in items)
          <div class="p-4 flex items-center justify-between hover:bg-slate-50 transition-colors">
            <span class="font-bold text-xs text-slate-900">{{ item.name }}</span>
            <a href="/${slug}/{{ item.id }}" class="text-xs text-indigo-600 font-bold hover:underline">Düzenle</a>
          </div>
        @end
      </div>
    @else
      <div class="p-12 text-center text-slate-400">
        <i class="${icon} text-4xl mb-3 text-slate-300 block"></i>
        <h3 class="text-sm font-bold text-slate-700">Henüz Kayıt Yok</h3>
        <p class="text-xs text-slate-500 mt-1 max-w-sm mx-auto">İlk kaydı oluşturmak için butonu kullanabilirsiniz.</p>
        <div class="mt-4">
          @!component('atlas::components/button', {
            text: 'Yeni ${title} Oluştur',
            href: '/${slug}/create',
            variant: 'primary',
            size: 'sm',
            icon: 'ti ti-plus'
          })
        </div>
      </div>
    @end
  @end
</div>

@end
`
    await fs.writeFile(path.join(addonDir, 'views', 'list.edge'), listEdge, 'utf-8')

    const formEdge = `@layout('atlas::components/layout')

@component('atlas::components/page_header', {
  title: item ? '${title} Düzenle' : 'Yeni ${title} Oluştur',
  subtitle: '${title} detay ve form bilgileri',
  breadcrumbs: [
    { label: '${title}', url: '/${slug}' },
    { label: item ? 'Düzenle' : 'Yeni Kayıt' }
  ]
})
  @slot('actions')
    @!component('atlas::components/button', {
      text: 'Listeye Dön',
      href: '/${slug}',
      variant: 'outline',
      size: 'sm'
    })
    @!component('atlas::components/button', {
      text: item ? 'Değişiklikleri Kaydet' : 'Kaydet',
      type: 'submit',
      form: '${slug}-form',
      variant: 'primary',
      size: 'sm',
      icon: 'ti ti-check'
    })
  @end
@end

<div class="max-w-3xl">
  <form id="${slug}-form" method="POST" action="{{ item ? '/${slug}/' + item.id : '/${slug}' }}" class="space-y-6">
    <input type="hidden" name="_csrf" value="{{ csrfToken }}">

    @component('atlas::components/card', {
      title: 'Genel Bilgiler',
      subtitle: 'Kayıt detayları'
    })
      <div class="space-y-4">
        @component('atlas::components/form_group', {
          label: '${title} Adı',
          id: 'name',
          required: true
        })
          <input
            type="text"
            id="name"
            name="name"
            value="{{ item ? item.name : '' }}"
            class="px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/5 transition-all"
            placeholder="Örn: Yeni ${title} Kaydı"
            required
          />
        @end
      </div>
    @end
  </form>
</div>

@end
`
    await fs.writeFile(path.join(addonDir, 'views', 'form.edge'), formEdge, 'utf-8')

    const settingsEdge = `@layout('atlas::components/layout')

@component('atlas::components/page_header', {
  title: '${title} Ayarları',
  subtitle: 'Modül konfigürasyonu ve parametreleri',
  breadcrumbs: [
    { label: 'Ayarlar', url: '/settings' },
    { label: '${title}', url: '/${slug}' },
    { label: 'Konfigürasyon' }
  ]
})
  @slot('actions')
    @!component('atlas::components/button', {
      text: 'Ayarlar Merkezine Dön',
      href: '/settings',
      variant: 'outline',
      size: 'sm'
    })
    @!component('atlas::components/button', {
      text: 'Ayarları Kaydet',
      type: 'submit',
      form: '${slug}-settings-form',
      variant: 'primary',
      size: 'sm',
      icon: 'ti ti-check'
    })
  @end
@end

<div class="max-w-3xl">
  <form id="${slug}-settings-form" method="POST" action="/${slug}/settings" class="space-y-6">
    <input type="hidden" name="_csrf" value="{{ csrfToken }}">

    @component('atlas::components/card', {
      title: 'Parametreler',
      subtitle: '${title} çalışma kuralları'
    })
      <p class="text-xs text-slate-500 font-medium">Bu modüle ait konfigürasyon seçeneklerini buraya ekleyebilirsiniz.</p>
    @end
  </form>
</div>

@end
`
    await fs.writeFile(path.join(addonDir, 'views', 'settings.edge'), settingsEdge, 'utf-8')

    this.logger.success(`✅ "${title}" (${slug}) modülü başarıyla oluşturuldu!`)
    this.logger.log(`  📁 Dizin: addons/${slug}`)
    this.logger.log(`  🌐 Rota: http://localhost:3333/${slug}`)
    this.logger.log(`  ⚙️  Ayar: http://localhost:3333/${slug}/settings`)
  }
}
