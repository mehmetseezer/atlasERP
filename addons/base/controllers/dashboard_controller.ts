import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'

interface RecentOperation {
  type: 'sale' | 'purchase'
  ref: string
  amount: number
  status: string
  href: string
  date: string
}

export default class DashboardController {
  async index({ view }: HttpContext) {
    const kpis = {
      contactsCount: 0,
      productsCount: 0,
      salesCount: 0,
      salesVolume: 0,
      purchaseCount: 0,
      purchaseVolume: 0,
    }
    const recentOps: RecentOperation[] = []

    const safeCount = async (table: string): Promise<number> => {
      try {
        const row = await db.from(table).count('* as total').first()
        return Number(row?.total || 0)
      } catch {
        return 0
      }
    }

    const [contactsCount, productsCount] = await Promise.all([
      safeCount('contacts'),
      safeCount('product_templates'),
    ])
    kpis.contactsCount = contactsCount
    kpis.productsCount = productsCount

    try {
      const salesAgg = await db
        .from('sales_orders')
        .count('* as total')
        .sum('amount_total as volume')
        .first()
      kpis.salesCount = Number(salesAgg?.total || 0)
      kpis.salesVolume = Number(salesAgg?.volume || 0)

      const latestSales = await db
        .from('sales_orders')
        .select('id', 'name', 'amount_total', 'state', 'created_at')
        .orderBy('id', 'desc')
        .limit(4)

      for (const s of latestSales) {
        recentOps.push({
          type: 'sale',
          ref: String(s.name || `SO-${s.id}`),
          amount: Number(s.amount_total || 0),
          status: String(s.state || 'draft'),
          href: `/sales/${s.id}`,
          date: s.created_at ? String(s.created_at).slice(0, 10) : '',
        })
      }
    } catch {
      // Sales addon table may not be installed
    }

    try {
      const purchaseAgg = await db
        .from('purchase_orders')
        .count('* as total')
        .sum('amount_total as volume')
        .first()
      kpis.purchaseCount = Number(purchaseAgg?.total || 0)
      kpis.purchaseVolume = Number(purchaseAgg?.volume || 0)

      const latestPurchases = await db
        .from('purchase_orders')
        .select('id', 'name', 'amount_total', 'state', 'created_at')
        .orderBy('id', 'desc')
        .limit(4)

      for (const p of latestPurchases) {
        recentOps.push({
          type: 'purchase',
          ref: String(p.name || `PO-${p.id}`),
          amount: Number(p.amount_total || 0),
          status: String(p.state || 'draft'),
          href: `/purchase/${p.id}`,
          date: p.created_at ? String(p.created_at).slice(0, 10) : '',
        })
      }
    } catch {
      // Purchase addon table may not be installed
    }

    recentOps.sort((a, b) => (b.date || '').localeCompare(a.date || ''))

    const hour = new Date().getHours()
    const greeting = hour < 12 ? 'Günaydın' : hour < 18 ? 'İyi günler' : 'İyi akşamlar'
    const todayFormatted = new Intl.DateTimeFormat('tr-TR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date())

    return view.render('base::dashboard', {
      kpis,
      recentOps: recentOps.slice(0, 6),
      greeting,
      todayFormatted,
    })
  }
}
