#!/usr/bin/env node
/**
 * atlas CLI giriş noktası (Mimari Kitapçık 9). Statik komutlar (module:new, make:entity) burada;
 * runtime komutları için: node apps/server/bin/console.ts <komut>.
 * Kök dizinden: npm run atlas -- <komut> ...
 */
import { run } from '../src/cli.ts'

process.exitCode = run(process.argv.slice(2), {
  cwd: process.env.INIT_CWD ?? process.cwd(),
  out: (line) => console.log(line),
  err: (line) => console.error(line),
})
