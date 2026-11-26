import { test } from '@japa/runner'
import http from 'node:http'
import server from '@adonisjs/core/services/server'
import User from '../../addons/base/models/user.ts'
import { buildCsv, buildExportUrl, sanitizeCsvCell } from '../../app/core/utils/export.ts'

test.group('Senior Excel/CSV Export Engine', (group) => {
  let httpServer: http.Server
  let baseUrl: string
  let authCookieHeader = ''

  group.setup(async () => {
    httpServer = http.createServer(server.handle.bind(server))
    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve())
    })
    const addr = httpServer.address()
    const port = typeof addr === 'object' && addr ? addr.port : 3333
    baseUrl = `http://127.0.0.1:${port}`

    const email = `export_admin_${Date.now()}@atlas.test`
    const password = 'Password123!'
    await User.create({
      fullName: 'Export Test SuperAdmin',
      email,
      password,
      isSuperuser: true,
      status: 'active',
    })

    const jar = new Map<string, string>()
    const extract = (res: Response) => {
      const cookies = res.headers.getSetCookie ? res.headers.getSetCookie() : []
      for (const raw of cookies) {
        const part = raw.split(';')[0]
        const idx = part.indexOf('=')
        if (idx > 0) jar.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim())
      }
    }
    const serialize = () =>
      Array.from(jar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ')

    const loginPage = await fetch(`${baseUrl}/login`, { redirect: 'manual' })
    extract(loginPage)
    const html = await loginPage.text()
    const csrfMatch =
      html.match(/name=['"]_csrf['"][^>]*value=['"]([^'"]+)['"]/) ||
      html.match(/value=['"]([^'"]+)['"][^>]*name=['"]_csrf['"]/)
    const csrfToken = csrfMatch ? csrfMatch[1] : ''

    const postRes = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Cookie': serialize(),
      },
      body: new URLSearchParams({ email, password, _csrf: csrfToken }).toString(),
      redirect: 'manual',
    })
    extract(postRes)
    authCookieHeader = serialize()
  })

  group.teardown(async () => {
    await new Promise<void>((resolve, reject) => {
      httpServer.close((err) => (err ? reject(err) : resolve()))
    })
  })

  test('E1: buildCsv outputs UTF-8 BOM, Turkish characters, and RFC 4180 semicolon escaping', ({
    assert,
  }) => {
    const csv = buildCsv(
      [
        { header: 'Ürün Adı', value: (r: { name: string; price: number }) => r.name },
        { header: 'Fiyat', value: (r) => r.price },
      ],
      [{ name: 'Özel "Şişe"; 500ml', price: 125.5 }]
    )

    assert.isTrue(csv.startsWith('\uFEFF'))
    assert.include(csv, 'Ürün Adı;Fiyat\r\n')
    assert.include(csv, '"Özel ""Şişe""; 500ml";125.5')
  })

  test('E2: sanitizeCsvCell neutralizes formula injection while preserving negative numbers', ({
    assert,
  }) => {
    assert.equal(sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`)
    assert.equal(sanitizeCsvCell('+1+1'), `'+1+1`)
    assert.equal(sanitizeCsvCell('@SUM(A1:A5)'), `'@SUM(A1:A5)`)
    assert.equal(sanitizeCsvCell('-250.75'), '-250.75')
    assert.equal(sanitizeCsvCell(true), 'Evet')
    assert.equal(sanitizeCsvCell(false), 'Hayır')
  })

  test('E3: buildExportUrl preserves active filters and strips pagination params', ({ assert }) => {
    const url = buildExportUrl('/product', { q: 'PLC', role: 'sold', page: '3', perPage: '25' })
    assert.include(url, 'q=PLC')
    assert.include(url, 'role=sold')
    assert.include(url, 'export=csv')
    assert.notInclude(url, 'page=')
    assert.notInclude(url, 'perPage=')
  })

  test('E4: Authenticated GET /product?export=csv and /contacts?export=csv return valid CSV attachments', async ({
    assert,
  }) => {
    for (const path of ['/product?export=csv', '/contacts?export=csv', '/sales?export=csv']) {
      const res = await fetch(`${baseUrl}${path}`, {
        headers: { Cookie: authCookieHeader },
        redirect: 'manual',
      })
      assert.equal(res.status, 200, `Expected 200 for ${path}`)
      assert.include(res.headers.get('content-type') || '', 'text/csv')
      assert.include(res.headers.get('content-disposition') || '', 'attachment; filename=')
      const rawBytes = new Uint8Array(await res.arrayBuffer())
      assert.isTrue(
        rawBytes[0] === 0xef && rawBytes[1] === 0xbb && rawBytes[2] === 0xbf,
        `Expected raw UTF-8 BOM bytes (EF BB BF) for ${path}`
      )
    }
  })
})
