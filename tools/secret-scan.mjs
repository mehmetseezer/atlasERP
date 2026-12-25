#!/usr/bin/env node
/**
 * Sır taraması (Mimari Kitapçık 8.12, 10.2 adım 6): git'in izlediği dosyalarda bilinen anahtar
 * ve token biçimlerini arar. Bulursa 1 ile çıkar; değeri yazmaz, yalnızca yerini bildirir.
 * Bilinçli örnek değerin satırına "secret-scan: ok" yazılır.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'

const RULES = [
  ['özel anahtar', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
  ['AWS erişim anahtarı', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/],
  ['Google API anahtarı', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Slack token', /\bxox[abprs]-[0-9A-Za-z-]{10,}/],
  ['Anthropic/OpenAI anahtarı', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/],
  ['npm token', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['adreste parola', /\b(?:postgres(?:ql)?|mysql|smtps?|imaps?|https?):\/\/[^\s:/@'"`$]+:[^\s:/@'"`$]{8,}@/],
  ['dolu ortam sırrı', /^(?:APP_KEY|ATLAS_FIELD_KEYS|SMTP_PASSWORD)=[^\s#$<]{12,}/m],
]
const MAX_BYTES = 2 * 1024 * 1024

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean)
const findings = []
for (const file of files) {
  if (/(?:^|\/)\.env(?:\.|$)/.test(file) && !/\.example$/.test(file)) findings.push(`${file}: ortam dosyası depoda olmamalı`)
  const info = statSync(file, { throwIfNoEntry: false })
  if (!info?.isFile() || info.size > MAX_BYTES) continue
  const text = readFileSync(file, 'utf8')
  if (text.includes('\0')) continue
  text.split('\n').forEach((line, i) => {
    if (line.includes('secret-scan: ok')) return
    for (const [name, pattern] of RULES) if (pattern.test(line)) findings.push(`${file}:${i + 1}: ${name}`)
  })
}
if (findings.length) {
  console.error(`✖ ${findings.length} olası sır bulundu:\n${findings.map((f) => `  ${f}`).join('\n')}`)
  process.exit(1)
}
console.log(`✔ sır taraması: ${files.length} dosyada bulgu yok`)
